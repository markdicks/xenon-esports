import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { getDbPool } from "@/lib/db";
import { auditBracket } from "@/lib/brackets";
import { bracketId, bracketStateSchema, matchId, resolveBracket, type BracketState, type ResolvedMatch } from "@/lib/bracket-contract";
import { communityError as fail } from "@/lib/community-security";
import { valorantEventId } from "@/lib/community-contract";
import { buildTournamentSchedule } from "@/lib/tournament-schedule";
import { ensureTournamentStorage, tournamentScheduleConfig, tournamentSettings, type TournamentSettings } from "@/lib/tournament-storage";
import { rowFor, settingsFor, signLink, startVeto, transaction, visible, type TournamentActor } from "@/lib/tournaments";
import { decodeValorantRoster, discordId, isApprovedValorantEntry, teamPlayerSchema, valorantStarters } from "@/lib/valorant-team-contract";
import { averageRank, lookupValorantRank, rankPoints, riotKey, type RankSample } from "@/lib/valorant-rank";

const teamName = z.string().trim().min(1).max(80);
const riotId = teamPlayerSchema.transform((player) => player.riotId);
const generation = z.string().regex(/^[a-f0-9]{12}$/);
const side = z.union([z.literal(0), z.literal(1)]);
const kinds = z.enum(["review", "accepted", "veto"]);
const decision = { matchId, generation, choice: z.enum(["accept", "swap"]), out: riotId.optional(), in: riotId.optional() };
export const rankAdminSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("read") }).strict(),
  z.object({ op: z.literal("refresh"), team: teamName, player: riotId.optional() }).strict(),
  z.object({ op: z.literal("roster"), team: teamName, revision: z.string().regex(/^[a-f0-9]{64}$/),
    players: z.array(riotId).max(valorantStarters), substitute: riotId.nullable() }).strict(),
  z.object({ op: z.literal("correction"), team: teamName, player: riotId }).strict(),
  z.object({ op: z.literal("automation"), enabled: z.boolean() }).strict(),
  z.object({ op: z.enum(["queue", "pause"]), matchId }).strict(),
  z.object({ op: z.literal("simulate"), side, ...decision }).strict(),
  z.object({ ...decision, op: z.literal("adjust"), side, choice: z.literal("swap") }).strict(),
]);
export const rankCaptainSchema = z.object({ id: bracketId, guildId: discordId, captainId: discordId, ...decision }).strict();
export const rankWorkerSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("list"), guildId: discordId }).strict(),
  z.object({ op: z.literal("tick"), id: bracketId, guildId: discordId }).strict(),
  z.object({ op: z.literal("receipt"), id: bracketId, guildId: discordId, matchId, generation, side, kind: kinds }).strict(),
]);
type Admin = z.output<typeof rankAdminSchema>;
type Captain = z.output<typeof rankCaptainSchema>;
type Worker = z.output<typeof rankWorkerSchema>;
type Kind = z.infer<typeof kinds>;
type Side = z.infer<typeof side>;
type Lineup = { players: string[]; substitute: string | null };
type Team = Lineup & { name: string; captain: string | null; disqualified: boolean };
type Played = ResolvedMatch & { teamA: NonNullable<ResolvedMatch["teamA"]>; teamB: NonNullable<ResolvedMatch["teamB"]> };
type Match = { match: Played; startsAt: string; teams: [Team, Team]; signature: string };
type ReviewSide = { captain: string; name: string; players: string[]; accepted: boolean; average: NonNullable<ReturnType<typeof averageRank>>;
  ranks: Record<string, RankSample>;
  sent?: Partial<Record<Kind, boolean>>; attempt?: Partial<Record<Kind, number>> };
type Review = { generation: string; signature: string; startsAt: string; queued: boolean; sides: [ReviewSide, ReviewSide] };
export type RankWorkflow = { enabled?: boolean; rosters?: Record<string, Lineup>; samples?: Record<string, RankSample>;
  reviews?: Record<string, Review>; paused?: Record<string, true> };
type Job = { tournamentId: string; title: string; id: string; label: string; generation: string; startsAt: string; side: Side; kind: Kind;
  to: string; team: string; players: { id: string; sample?: RankSample }[]; average: ReviewSide["average"]; opponent: string;
  opponentAverage: ReviewSide["average"]; token?: string };
const minute = 60_000;
const sampleAge = 72 * 60 * minute;
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const fixtureCaptain = "100000000000000001";
const rankActor = (guildId: string, discordActor = fixtureCaptain): TournamentActor =>
  ({ guildId, actorId: discordActor, actorName: "Tournament rank review", owner: false, communityManager: false, roleIds: [] });

function lineupFrom(row: RowDataPacket): Lineup | null {
  const roster = decodeValorantRoster(row.roster);
  return roster.entryType === "team" && isApprovedValorantEntry(roster) && !roster.withdrawal
    ? { players: roster.players.map(({ riotId }) => riotId), substitute: roster.substitute?.riotId ?? null } : null;
}

async function loadTeams(c: Pick<PoolConnection, "execute">, id: string, state: BracketState, settings: TournamentSettings): Promise<Team[]> {
  const defaults = new Map<string, { lineup: Lineup; captain: string }>();
  if (!settings.rehearsal && state.acceptingTeams !== undefined) {
    const [rows] = await c.execute<RowDataPacket[]>("SELECT team_name, captain_id, roster FROM valorant_teams WHERE bracket_id = ?", [id]);
    for (const row of rows) {
      const lineup = lineupFrom(row);
      if (lineup) defaults.set(String(row.team_name), { lineup, captain: String(row.captain_id) });
    }
  }
  const disqualified = new Set([...(state.withdrawnSeeds ?? []), ...(state.disqualifiedSeeds ?? [])]);
  return state.entrants.flatMap((name, index) => {
    if (!name) return [];
    const registered = defaults.get(name);
    const version = settings.rank?.rosters?.[hash(name)];
    const lineup = version ?? registered?.lineup ?? (settings.rehearsal
      ? { players: Array.from({ length: 5 }, (_, p) => `Test${index + 1}Player${p + 1}#TEST`), substitute: `Test${index + 1}Sub#TEST` }
      : { players: [], substitute: null });
    const captain = (Object.hasOwn(settings.captains, name) ? settings.captains[name] : registered?.captain) || null;
    return [{ name, ...lineup, captain, disqualified: disqualified.has(index + 1) }];
  });
}

function getAverage(players: string[], workflow: RankWorkflow, now = Date.now()) {
  return players.length === valorantStarters ? averageRank(players.map((id) => {
    const sample = workflow.samples?.[riotKey(id)];
    return sample && now - Date.parse(sample.checkedAt) <= sampleAge ? rankPoints(sample) : null;
  })) : null;
}

async function matchContexts(state: BracketState, settings: TournamentSettings, teams: Team[]) {
  const { matches } = resolveBracket(state);
  const schedule = buildTournamentSchedule(state, await tournamentScheduleConfig(settings), matches, settings.matchStarts);
  const slots = new Map([...schedule.friday, ...schedule.saturday].filter((slot) => slot.start && slot.status === "ready").map((slot) => [slot.matchId, slot.start]));
  const byName = new Map(teams.map((team) => [team.name, team]));
  return matches.flatMap((match): Match[] => {
    const startsAt = slots.get(match.id);
    if (!startsAt || !match.ready || !match.needed || match.complete || match.autoAdvance || !match.teamA || !match.teamB
      || (settings.matches[match.id]?.started && !settings.matches[match.id]?.canceled) || state.scores[match.id]) return [];
    const a = byName.get(match.teamA.name), b = byName.get(match.teamB.name);
    if (!a || !b || a.disqualified || b.disqualified) return [];
    return [{ match: { ...match, teamA: match.teamA, teamB: match.teamB }, startsAt, teams: [a, b], signature: hash([startsAt, a, b]) }];
  });
}

function makeReview(context: Match, workflow: RankWorkflow, rehearsal: boolean, queued: boolean): Review | null {
  const [a, b] = context.teams;
  const averageA = getAverage(a.players, workflow), averageB = getAverage(b.players, workflow);
  if (!averageA || !averageB || (!rehearsal && (!a.captain || !b.captain || a.captain === b.captain))) return null;
  const ranks = (players: string[]) => Object.fromEntries(players.map(riotKey).flatMap((key) => {
    const sample = workflow.samples?.[key];
    return sample ? [[key, sample] as const] : [];
  }));
  return { generation: randomBytes(6).toString("hex"), signature: context.signature, startsAt: context.startsAt, queued,
    sides: [{ captain: a.captain ?? fixtureCaptain, name: a.name, players: a.players, accepted: false, average: averageA, ranks: ranks(a.players) },
      { captain: b.captain ?? fixtureCaptain, name: b.name, players: b.players, accepted: false, average: averageB, ranks: ranks(b.players) }] };
}

function findTeam(teams: Team[], name: string) {
  const team = teams.find((entry) => entry.name === name && !entry.disqualified);
  if (!team) return fail("Choose an active tournament team.", 404);
  return team;
}

function validLineup(teams: Team[], team: Team, roster: Lineup) {
  const tags = [...roster.players, ...(roster.substitute ? [roster.substitute] : [])].map(riotKey);
  if (new Set(tags).size !== tags.length) fail("A Riot ID can only appear once on the roster.", 400);
  const other = new Set(teams.filter((item) => item.name !== team.name && !item.disqualified)
    .flatMap((item) => [...item.players, ...(item.substitute ? [item.substitute] : [])].map(riotKey)));
  if (tags.some((tag) => other.has(tag))) fail("A replacement cannot already be registered to another active team.", 409);
}

async function readContext(c: PoolConnection, id: string, guildId: string, actor?: TournamentActor, write = false) {
  const row = await rowFor(c, id, guildId, write), settings = await settingsFor(c, id, write);
  if (row.event_id !== valorantEventId || (actor && !visible(actor, settings))) fail("Tournament unavailable.", 404);
  const state = bracketStateSchema.parse(typeof row.state === "string" ? JSON.parse(row.state) : row.state);
  const teams = await loadTeams(c, id, state, settings);
  const workflow = (settings.rank ??= {});
  return { row, settings, state, teams, workflow };
}

const writeRank = (c: PoolConnection, id: string, settings: TournamentSettings) =>
  c.execute("UPDATE event_tournament_admin SET settings = ? WHERE bracket_id = ?", [JSON.stringify(settings), id]);

export async function tournamentRankAdmin(actor: TournamentActor, id: string, input: Admin) {
  if (input.op === "simulate" || input.op === "adjust") {
    return captainRankAction({ ...input, id, guildId: actor.guildId, captainId: actor.actorId }, actor, input.side, input.op === "adjust");
  }
  if (input.op === "refresh") {
    const { teams, settings } = await transaction((c) => readContext(c, id, actor.guildId, actor));
    const team = findTeam(teams, input.team);
    const tags = [...team.players, ...(team.substitute ? [team.substitute] : [])].filter((tag) => !input.player || riotKey(tag) === riotKey(input.player));
    if (!tags.length) fail("Choose a Riot ID from this team’s roster.", 400);
    const results: [string, RankSample][] = [];
    for (let i = 0; i < tags.length; i += 3) results.push(...await Promise.all(tags.slice(i, i + 3)
      .map(async (tag): Promise<[string, RankSample]> => [riotKey(tag), await lookupValorantRank(tag, settings.rehearsal)])));
    return transaction(async (c) => {
      const { teams: currentTeams, settings: current, workflow } = await readContext(c, id, actor.guildId, actor, true);
      if (hash(team) !== hash(findTeam(currentTeams, input.team))) fail("The team roster changed. Refresh its ranks again.", 409);
      workflow.samples = { ...workflow.samples, ...Object.fromEntries(results) };
      await writeRank(c, id, current);
      return { success: true };
    });
  }
  return transaction(async (c) => {
    const { teams, state, settings, workflow } = await readContext(c, id, actor.guildId, actor, input.op !== "read");
    if (input.op === "read") {
      const matches = await matchContexts(state, settings, teams);
      return { enabled: Boolean(workflow.enabled), teams: teams.map(({ name, players, substitute, captain, disqualified }) => ({
        name, captain, disqualified, revision: hash([players, substitute]), average: getAverage(players, workflow),
        players: players.map((id) => ({ id, sample: workflow.samples?.[riotKey(id)] })),
        substitute: substitute ? { id: substitute, sample: workflow.samples?.[riotKey(substitute)] } : null,
      })), matches: matches.map(({ match, teams, signature, startsAt }) => {
        const saved = workflow.reviews?.[match.id];
        const review = saved?.signature === signature ? saved : null;
        return { id: match.id, label: match.label, teams: teams.map(({ name }) => name), startsAt,
          paused: Boolean(workflow.paused?.[match.id]), generation: review?.generation,
          review: review?.sides.map(({ players, average, accepted, sent, attempt }) => ({ players, average, accepted, sent, attempt })),
          ready: Boolean(makeReview({ match, teams, signature, startsAt }, workflow, settings.rehearsal, false)) };
      }) };
    }
    if (input.op === "correction") {
      const team = findTeam(teams, input.team);
      if (![...team.players, team.substitute].some((tag) => tag && riotKey(tag) === riotKey(input.player))) fail("Choose a current player from this roster.", 400);
      if (!team.captain && !settings.rehearsal) fail("Assign a Discord captain first.", 409);
      await auditBracket(c, id, actor, "tournament_rank_correction_requested", null, { team: team.name, player: input.player });
      return { team: team.name, captain: settings.rehearsal ? actor.actorId : team.captain, title: state.name, rehearsal: settings.rehearsal };
    }
    let detail: Record<string, unknown> = {};
    if (input.op === "automation") {
      if (settings.rehearsal && input.enabled) fail("Test brackets use simulated confirmations.", 409);
      workflow.enabled = input.enabled;
      if (!input.enabled) for (const review of Object.values(workflow.reviews ?? {})) review.queued = false;
      detail = { enabled: input.enabled };
    } else if (input.op === "roster") {
      const team = findTeam(teams, input.team), roster = { players: input.players, substitute: input.substitute };
      if (input.revision !== hash([team.players, team.substitute])) fail("This roster changed. Reload Teams first.", 409);
      validLineup(teams, team, roster);
      workflow.rosters = { ...workflow.rosters, [hash(team.name)]: roster };
      detail = { team: team.name, previous: { players: team.players, substitute: team.substitute }, ...roster };
    } else {
      const context = (await matchContexts(state, settings, teams)).find(({ match }) => match.id === input.matchId);
      if (!context) return fail("Choose an upcoming match with both teams and a scheduled start.", 409);
      workflow.reviews ??= {};
      workflow.paused ??= {};
      if (input.op === "pause") {
        workflow.paused[input.matchId] = true;
        delete workflow.reviews[input.matchId];
      } else {
        if (!settings.rehearsal && Date.parse(context.startsAt) <= Date.now()) fail("The scheduled match start has passed.", 409);
        const prior = workflow.reviews[input.matchId];
        const review = prior?.signature === context.signature ? prior : makeReview(context, workflow, settings.rehearsal, !settings.rehearsal);
        if (!review) return fail("Verify five ranks per team and assign both Discord captains first.", 409);
        review.queued = !settings.rehearsal;
        workflow.reviews[input.matchId] = review;
        delete workflow.paused[input.matchId];
      }
      detail = { matchId: input.matchId };
    }
    await writeRank(c, id, settings);
    await auditBracket(c, id, actor, `tournament_rank_${input.op}`, null, detail);
    return { success: true };
  });
}

export function swapReviewPlayer(review: Review, side: Side, out: string, incoming: string, sample: RankSample) {
  const current = review.sides[side], opponent = review.sides[side === 0 ? 1 : 0];
  const index = current.players.findIndex((id) => riotKey(id) === riotKey(out));
  if (index < 0 || [...current.players, ...opponent.players].some((id) => riotKey(id) === riotKey(incoming))) {
    return fail("Choose a current starter and a different player who is outside both lineups.", 400);
  }
  const players = current.players.with(index, incoming);
  const ranks = { ...current.ranks, [riotKey(incoming)]: sample };
  const average = averageRank(players.map((player) => rankPoints(ranks[riotKey(player)])));
  if (!average) return fail("The replacement’s rank could not be verified. Check their Riot ID and ask a match admin to refresh the ranks.", 409);
  if (average.points > opponent.average.points) return fail("That change would put your average above the opposing team’s average.", 409);
  current.players = players;
  current.average = average;
  delete ranks[riotKey(out)];
  current.ranks = ranks;
  for (const entry of review.sides) {
    entry.accepted = false;
    entry.sent = {};
    entry.attempt = {};
  }
  review.generation = randomBytes(6).toString("hex");
}

export async function captainRankAction(input: Captain, admin?: TournamentActor, selectedSide?: Side, liveAdjustment = false) {
  const withReview = async (c: PoolConnection, write: boolean) => {
    const context = await readContext(c, input.id, input.guildId, admin, write);
    const { settings, teams, state, workflow } = context;
    if (settings.rehearsal !== Boolean(admin && !liveAdjustment)) return fail("This rank review is not available here.", 403);
    const match = (await matchContexts(state, settings, teams)).find(({ match }) => match.id === input.matchId);
    const review = workflow.reviews?.[input.matchId];
    if (!match || !review || review.signature !== match.signature || input.generation !== review.generation
      || (!settings.rehearsal && (!review.queued && !workflow.enabled || Date.parse(review.startsAt) <= Date.now()))) {
      return fail("This rank review expired or changed. Ask a tournament admin for the current review.", 409);
    }
    const side = selectedSide ?? review.sides.findIndex(({ captain }) => captain === input.captainId);
    if (side !== 0 && side !== 1) return fail("Only the assigned captain can respond to this rank review.", 403);
    return { ...context, match, review, side: side === 0 ? 0 as const : 1 as const };
  };
  let sample: RankSample | undefined;
  if (input.choice === "swap") {
    if (!input.out || !input.in) return fail("Enter the outgoing and incoming Riot IDs.", 400);
    const { settings } = await transaction((c) => withReview(c, false));
    sample = await lookupValorantRank(input.in, settings.rehearsal);
  }
  return transaction(async (c) => {
    const { settings, workflow, teams, review, side } = await withReview(c, true);
    if (sample && input.out && input.in) {
      if (review.sides.every(({ accepted }) => accepted)) return fail("Both captains have already confirmed this lineup. Ask a match admin to reopen the review.", 409);
      const incoming = riotKey(input.in);
      if (teams.some((team) => !team.disqualified && team.name !== review.sides[side].name
        && [...team.players, team.substitute].some((tag) => tag && riotKey(tag) === incoming))) {
        return fail("The replacement is already registered to another tournament team.", 409);
      }
      swapReviewPlayer(review, side, input.out, input.in, sample);
      workflow.samples = { ...workflow.samples, [incoming]: sample };
    } else {
      if (review.sides[side].accepted) return { success: true, confirmed: review.sides.every(({ accepted }) => accepted) };
      review.sides[side].accepted = true;
    }
    await writeRank(c, input.id, settings);
    await auditBracket(c, input.id, admin ?? rankActor(input.guildId, input.captainId), `${admin ? "tournament" : "captain"}_rank_${input.choice}`, null,
      { matchId: input.matchId, team: review.sides[side].name, ...(sample ? { removed: input.out, added: input.in } : {}) });
    return { success: true, confirmed: review.sides.every(({ accepted }) => accepted) };
  });
}

export function dueRankKind(review: Review, side: Side, now: number): Kind | null {
  const data = review.sides[side];
  if (Date.parse(review.startsAt) <= now) return null;
  if (review.sides.every(({ accepted }) => accepted)) {
    if (!data.sent?.accepted) return "accepted";
    if (!data.sent?.veto && Date.parse(review.startsAt) <= now + 30 * minute) return "veto";
    return null;
  }
  return data.accepted || data.sent?.review ? null : "review";
}

export async function tournamentRankWorker(input: Worker) {
  if (input.op === "list") {
    await ensureTournamentStorage();
    const [rows] = await getDbPool().execute<RowDataPacket[]>(`SELECT b.id, a.settings FROM event_tournament_admin a
      JOIN event_brackets b ON b.id = a.bracket_id WHERE b.event_id = ? AND b.guild_id = ?
      AND JSON_EXTRACT(a.settings, '$.rank') IS NOT NULL`, [valorantEventId, input.guildId]);
    return { ids: rows.filter((row) => {
      const settings = tournamentSettings(row.settings);
      return !settings.rehearsal && (settings.rank?.enabled || Object.values(settings.rank?.reviews ?? {})
        .some((review) => review.queued && Date.parse(review.startsAt) > Date.now()));
    }).map(({ id }) => String(id)) };
  }
  return transaction(async (c) => {
    const { workflow, teams, state, settings } = await readContext(c, input.id, input.guildId, undefined, true);
    if (settings.rehearsal) return { jobs: [] };
    const contexts = await matchContexts(state, settings, teams);
    if (input.op === "receipt") {
      const review = workflow.reviews?.[input.matchId], match = contexts.find(({ match }) => match.id === input.matchId);
      if (!review || review.generation !== input.generation || review.signature !== match?.signature || !review.sides[input.side].attempt?.[input.kind]) {
        return fail("That notification was superseded.", 409);
      }
      const data = review.sides[input.side];
      data.sent = { ...data.sent, [input.kind]: true };
      const session = settings.matches[input.matchId];
      if (input.kind === "veto" && session && !session.canceled) {
        session.sides[input.side].delivered = true;
        if (session.sides.every(({ delivered }) => delivered)) settings.focus ??= session.id;
      }
      await writeRank(c, input.id, settings);
      await auditBracket(c, input.id, rankActor(input.guildId), `tournament_rank_${input.kind}_sent`, null, { matchId: input.matchId, team: data.name });
      return { success: true };
    }
    const now = Date.now(), jobs: Job[] = [];
    for (const context of contexts) {
      if (workflow.paused?.[context.match.id] || Date.parse(context.startsAt) <= now) continue;
      const current = workflow.reviews?.[context.match.id];
      let review = current?.signature === context.signature ? current : undefined;
      if (!review && workflow.enabled && Date.parse(context.startsAt) <= now + 120 * minute) {
        review = makeReview(context, workflow, false, false) ?? undefined;
        if (review) (workflow.reviews ??= {})[context.match.id] = review;
      }
      if (!review || (!review.queued && !workflow.enabled)) continue;
      for (const side of [0, 1] as const) {
        const kind = dueRankKind(review, side, now), data = review.sides[side], opponent = review.sides[side === 0 ? 1 : 0];
        if (!kind || (data.attempt?.[kind] ?? 0) > now - 120_000) continue;
        const token = kind === "veto" ? signLink(input.id, startVeto(input.id, settings, context.match, rankActor(input.guildId),
          [review.sides[0].captain, review.sides[1].captain]), side) : undefined;
        data.attempt = { ...data.attempt, [kind]: now };
        jobs.push({ tournamentId: input.id, title: state.name, id: context.match.id, label: context.match.label,
          generation: review.generation, startsAt: review.startsAt, side, kind, to: data.captain, team: data.name,
          players: data.players.map((id) => ({ id, sample: data.ranks[riotKey(id)] })), average: data.average,
          opponent: opponent.name, opponentAverage: opponent.average, token });
      }
      if (jobs.length >= 6) break;
    }
    if (jobs.length) await writeRank(c, input.id, settings);
    return { jobs };
  });
}
