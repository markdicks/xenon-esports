import { z } from "zod";
import { resolveBracket, type BracketState, type ResolvedMatch } from "@/lib/bracket-contract";
import type { EventSettings } from "@/lib/community-contract";

const minute = 60_000;
const day = 24 * 60 * minute;
const sastOffset = 2 * 60 * minute;
const iso = (time: number) => new Date(time).toISOString();
const sastMidnight = (time: number) => Math.floor((time + sastOffset) / day) * day - sastOffset;
const starts = { friday: "2026-12-11T16:00:00.000Z", saturday: "2026-12-12T14:00:00.000Z" };
const admin = z.object({ id: z.string().regex(/^\d{17,20}$/), name: z.string().trim().min(1).max(120) }).strict().nullable();
const minutes = z.number().int().min(10).max(480);

export const tournamentScheduleSchema = z.object({
  fridayStart: z.iso.datetime(), fridayEnd: z.iso.datetime(), saturdayStart: z.iso.datetime(), finalEarliest: z.iso.datetime().nullable(),
  fridayLanes: z.union([z.literal(1), z.literal(2)]),
  adminA: admin, adminB: admin, saturdayAdmin: admin,
  bo1Minutes: minutes, bo3Minutes: minutes, bo5Minutes: minutes,
}).strict().superRefine((config, ctx) => {
  const friday = Date.parse(config.fridayStart), fridayEnd = Date.parse(config.fridayEnd), saturday = Date.parse(config.saturdayStart);
  const saturdayMidnight = sastMidnight(friday) + day;
  if (new Date(friday + sastOffset).getUTCDay() !== 5 || sastMidnight(saturday) !== saturdayMidnight) {
    ctx.addIssue({ code: "custom", path: ["saturdayStart"], message: "Choose a Friday and the following Saturday in SAST." });
  }
  if (fridayEnd <= friday || fridayEnd > saturdayMidnight) {
    ctx.addIssue({ code: "custom", path: ["fridayEnd"], message: "Set Friday’s cutoff after kickoff and no later than midnight SAST." });
  }
  if (config.finalEarliest && (Date.parse(config.finalEarliest) < saturday || sastMidnight(Date.parse(config.finalEarliest)) !== saturdayMidnight)) {
    ctx.addIssue({ code: "custom", path: ["finalEarliest"], message: "Set the earliest final time on Saturday after kickoff." });
  }
  if (config.fridayLanes === 2 && config.adminA && config.adminA.id === config.adminB?.id) {
    ctx.addIssue({ code: "custom", path: ["adminB"], message: "Use different match admins for parallel Friday lanes." });
  }
});
export type TournamentScheduleConfig = z.infer<typeof tournamentScheduleSchema>;

export function defaultTournamentSchedule(event?: Pick<EventSettings, "startsAt" | "tournament">): TournamentScheduleConfig {
  const config = (fridayStart: string, saturdayStart: string): TournamentScheduleConfig => ({
    fridayStart, fridayEnd: iso(sastMidnight(Date.parse(fridayStart)) + day), saturdayStart, finalEarliest: null,
    fridayLanes: 2, adminA: null, adminB: null, saturdayAdmin: null, bo1Minutes: 50, bo3Minutes: 140, bo5Minutes: 230,
  });
  if (event?.startsAt && event.tournament?.lastDayStartsAt) {
    const saved = tournamentScheduleSchema.safeParse(config(event.startsAt, event.tournament.lastDayStartsAt));
    if (saved.success) return saved.data;
  }
  return config(starts.friday, starts.saturday);
}

type Day = "friday" | "saturday";
type Route = { possible: boolean; after: string[] };
type Feeder = ResolvedMatch["a"];
type Task = { match: ResolvedMatch; label: string; day: Day; after: string[]; minutes: number; conditional: boolean;
  requestedStart: string | null; fixedStart: number | null; mainLobby: boolean };
type Planned = { task: Task; lane: number; start: number; end: number };
const empty = { possible: false, after: [] };
const feeders = (match: ResolvedMatch) => [match.a, match.b].flatMap((source) => "seed" in source ? [] : ["winner" in source ? source.winner : source.loser]);

function buildTasks(state: BracketState, config: TournamentScheduleConfig, matches: ResolvedMatch[], matchStarts: Record<string, string>) {
  const title = state.format === "single" ? matches.at(-1)! : matches.find((match) => match.id === "gf")!;
  const saturday = new Set([title.id, ...feeders(title)]);
  const withdrawn = new Set(state.withdrawnSeeds);
  const paths = new Map<string, { winner: Route; loser: Route }>();
  const days = new Map<string, Day>();
  function incoming(source: Feeder): Route {
    if ("seed" in source) return { possible: source.seed <= state.entrants.length && !withdrawn.has(source.seed), after: [] };
    return ("winner" in source ? paths.get(source.winner)?.winner : paths.get(source.loser)?.loser) ?? empty;
  }
  const tasks: Task[] = [];
  const skipped = [];
  for (const match of matches) {
    const finalsDay = saturday.has(match.id) || Boolean(match.reset);
    const label = state.format === "single" && finalsDay && match.id !== title.id ? `Semifinal ${match.number}` : match.label;
    const a = incoming(match.a), b = incoming(match.b);
    const after = Array.from(new Set([...a.after, ...b.after, ...(match.reset ? [title.id] : [])]));
    const requestedStart = Object.hasOwn(matchStarts, match.id) ? matchStarts[match.id] : null;
    const requestedDay = requestedStart ? scheduleDayForStart(requestedStart, config) : null;
    const defaultDay = requestedDay ?? (finalsDay ? "saturday" : "friday");
    const group = !match.complete && after.some((id) => days.get(id) === "saturday") ? "saturday" : defaultDay;
    const conditional = Boolean(match.reset && !title.complete);
    const canPlay = match.needed || conditional;
    if (!canPlay || match.autoAdvance || (!match.complete && (!a.possible || !b.possible))) {
      const winner = match.complete ? Boolean(match.winner && !withdrawn.has(match.winner.seed)) : canPlay && (a.possible || b.possible);
      paths.set(match.id, { winner: { possible: winner, after },
        loser: { possible: Boolean(match.walkover && match.loser && !withdrawn.has(match.loser.seed)), after } });
      if (canPlay) skipped.push({ matchId: match.id, label, day: group,
        status: match.walkover || match.withdrawal ? "walkover" as const : "bye" as const, winner: match.winner?.name ?? null });
      continue;
    }
    const minutes = match.bestOf === 1 ? config.bo1Minutes : match.bestOf === 3 ? config.bo3Minutes : config.bo5Minutes;
    const fixedStart = requestedStart && requestedDay === group ? Date.parse(requestedStart) : null;
    tasks.push({ match, label, day: group, after, minutes, conditional, requestedStart, fixedStart, mainLobby: group === "saturday" && finalsDay });
    days.set(match.id, group);
    paths.set(match.id, { winner: { possible: !match.complete || Boolean(match.winner && !withdrawn.has(match.winner.seed)), after: [match.id] },
      loser: { possible: !match.complete || Boolean(match.loser && !withdrawn.has(match.loser.seed)), after: [match.id] } });
  }
  return { title, tasks, skipped };
}

function place(tasks: Task[], start: number, lanes: number, known: Map<string, number>, firstFinal: number, titleId: string) {
  const laneOpens = Math.min(start, ...tasks.map((task) => task.fixedStart ?? start));
  const clocks = Array.from({ length: lanes }, () => laneOpens);
  const upcomingClocks = [...clocks];
  const remaining = [...tasks];
  const local = new Set(tasks.map(({ match }) => match.id));
  const completed = new Set(tasks.filter(({ match }) => match.complete).map(({ match }) => match.id));
  const placed: Planned[] = [];
  const critical = new Map<string, number>();
  for (const task of [...tasks].reverse()) {
    const downstream = tasks.filter((next) => next.after.includes(task.match.id)).map((next) => critical.get(next.match.id) ?? 0);
    critical.set(task.match.id, task.minutes + Math.max(0, ...downstream));
  }
  while (remaining.length) {
    const candidates = remaining.filter((task) => task.after.every((id) => !local.has(id) || known.has(id))).map((task) => {
      // A manually timed match can start as soon as its actual completed feeders and lane are free.
      const requested = task.fixedStart ?? start;
      const manual = task.fixedStart !== null && !task.match.complete;
      const dependencies = manual ? task.after.filter((id) => !completed.has(id)) : task.after;
      const earliest = Math.max(requested, ...dependencies.map((id) => known.get(id) ?? laneOpens), task.match.id === titleId ? firstFinal : laneOpens);
      const availableClocks = manual ? upcomingClocks : clocks;
      const openings = (task.mainLobby ? availableClocks.slice(0, 1) : availableClocks).map((clock) => Math.max(earliest, clock));
      const availableAt = Math.min(...openings);
      return { task, lane: openings.indexOf(availableAt), start: availableAt };
    });
    candidates.sort((a, b) => a.start - b.start || critical.get(b.task.match.id)! - critical.get(a.task.match.id)!
      || a.task.match.round - b.task.match.round || a.task.match.number - b.task.match.number || a.task.match.id.localeCompare(b.task.match.id));
    const next = candidates[0];
    if (!next) break;
    const end = next.start + next.task.minutes * minute;
    placed.push({ ...next, end });
    clocks[next.lane] = Math.max(clocks[next.lane], end);
    if (!next.task.match.complete) upcomingClocks[next.lane] = end;
    known.set(next.task.match.id, end);
    remaining.splice(remaining.indexOf(next.task), 1);
  }
  return placed.sort((a, b) => a.start - b.start || a.lane - b.lane);
}

export function buildTournamentSchedule(state: BracketState, config: TournamentScheduleConfig, matches = resolveBracket(state).matches, matchStarts: Record<string, string> = {}) {
  const { title, tasks, skipped } = buildTasks(state, config, matches, matchStarts);
  const times = new Map<string, number>();
  const fridayCutoff = Date.parse(config.fridayEnd);
  const friday = place(tasks.filter((task) => task.day === "friday"), Date.parse(config.fridayStart), config.fridayLanes, times, 0, title.id);
  const fridaySlots = friday.filter((entry) => entry.end <= fridayCutoff);
  const overflow = friday.filter((entry) => entry.end > fridayCutoff);
  // Saturday stays on its own timetable even when Friday needs more capacity.
  const saturdayStart = Date.parse(config.saturdayStart);
  const saturdayTasks = tasks.filter((task) => task.day === "saturday");
  const saturdayLanes = saturdayTasks.some((task) => !task.mainLobby) ? config.fridayLanes : 1;
  const saturday = place(saturdayTasks, saturdayStart, saturdayLanes, new Map(),
    config.finalEarliest ? Date.parse(config.finalEarliest) : 0, title.id);
  const saturdayCutoff = sastMidnight(saturdayStart) + day;
  const saturdayFinal = saturday.find(({ task, start }) => task.match.id === title.id && (start < saturdayCutoff
    || (task.fixedStart !== null && task.fixedStart < saturdayCutoff)));
  const fitsSaturday = (entry: Planned) => entry.end <= saturdayCutoff || Boolean(saturdayFinal && (entry === saturdayFinal || entry.task.match.reset));
  const saturdaySlots = saturday.filter(fitsSaturday);
  const summarize = (entry: Planned, slots: Planned[]) => {
    const { match } = entry.task;
    const overlap = slots.some((other) => other.lane !== entry.lane && entry.start < other.end && other.start < entry.end);
    const secondaryAdmin = config.saturdayAdmin && config.saturdayAdmin.id === config.adminB?.id ? config.adminA : config.adminB;
    const saturdayAdmin = entry.lane === 0 ? config.saturdayAdmin ?? (saturdayLanes === 2 ? config.adminA : null) : secondaryAdmin;
    const admin = entry.task.day === "saturday" ? saturdayAdmin : entry.lane === 0 ? config.adminA : config.adminB;
    return { matchId: match.id, label: entry.task.label, bestOf: match.bestOf, lane: entry.lane + 1, mainLobby: entry.task.mainLobby, admin: admin ?? null, overlap, requestedStart: entry.task.requestedStart,
      start: iso(entry.start), end: iso(entry.end), teams: [match.teamA?.name ?? match.sourceA, match.teamB?.name ?? match.sourceB],
      status: match.complete ? "completed" : entry.task.conditional ? "conditional" : match.ready ? "ready" : "awaiting teams" };
  };
  const fridayPlan = fridaySlots.map((entry) => summarize(entry, fridaySlots));
  const saturdayPlan = saturdaySlots.map((entry) => summarize(entry, saturdaySlots));
  const labels = (entries: Planned[]) => entries.map((entry) => ({ matchId: entry.task.match.id, label: entry.task.label,
    start: iso(entry.start), requestedStart: entry.task.requestedStart }));
  return { config, finalMatchId: title.id, friday: fridayPlan, saturday: saturdayPlan, skipped,
    fridayAdminsNeeded: fridayPlan.some((row) => row.overlap) ? 2 : fridayPlan.length ? 1 : 0,
    assignmentsNeeded: [...fridayPlan, ...saturdayPlan].filter((row) => row.status !== "completed" && !row.admin).length,
    overflow: labels(overflow), saturdayOverflow: labels(saturday.filter((entry) => !fitsSaturday(entry))),
    fridayEstimatedEnd: friday.length ? iso(Math.max(...friday.map((entry) => entry.end))) : null };
}

type CountdownTarget = { startsAt: string; label: string; matchId?: string };
export type TournamentCountdowns = { startingSoon: CountdownTarget | null; intermission: CountdownTarget | null };

export function upcomingTournamentSlots(schedule: ReturnType<typeof buildTournamentSchedule>, now: number) {
  const today = sastMidnight(now);
  return [...schedule.friday, ...schedule.saturday].filter((slot) => slot.status !== "conditional" && sastMidnight(Date.parse(slot.start)) >= today);
}

export function tournamentCountdowns(schedule: ReturnType<typeof buildTournamentSchedule>, startsAt: string | null, started: ReadonlySet<string>, now: number): TournamentCountdowns {
  const slots = upcomingTournamentSlots(schedule, now);
  const opening = slots[0];
  const next = slots.find((slot) => slot.status !== "completed" && !started.has(slot.matchId));
  const target = (slot: (typeof slots)[number] | undefined) => slot ? { startsAt: slot.start, label: slot.teams.join(" vs "), matchId: slot.matchId } : null;
  return { startingSoon: startsAt ? { startsAt, label: "Broadcast starts in" } : target(opening), intermission: target(next) };
}

export function scheduleDayForStart(startAt: string, config: TournamentScheduleConfig): Day | null {
  const value = Date.parse(startAt);
  const midnight = sastMidnight(value);
  if (midnight === sastMidnight(Date.parse(config.fridayStart)) && value < Date.parse(config.fridayEnd)) return "friday";
  if (midnight === sastMidnight(Date.parse(config.saturdayStart))) return "saturday";
  return null;
}
