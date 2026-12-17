const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const load = require("./load-typescript.cjs");
const veto = load("lib/tournament-veto.ts");

const eventId = "valorant-december-2026";
const guildId = "111111111111111111";
const owner = { guildId, actorId: "222222222222222222", actorName: "Owner", owner: true, communityManager: false, roleIds: [] };
const operator = { ...owner, owner: false, actorId: "333333333333333333", actorName: "Operator", roleIds: ["444444444444444444"] };
const keepOut = { ...operator, roleIds: ["555555555555555555"], communityManager: true };

function environment() {
  const liveId = "0123456789abcdef01234567";
  const brackets = new Map([[liveId, { id: liveId, guild_id: guildId, event_id: eventId, request_id: randomUUID(), revision: randomUUID(), published: 0,
    updated_at: new Date(), state: { name: "Live Cup", format: "single", entrants: ["Alpha", "Bravo", "Charlie", "Delta"], roundBestOf: 1, finalBestOf: 3, scores: {} } }]]);
  const settings = new Map(), audit = [];
  const db = { async execute(sql, args = []) {
    const [a, b, c, d, f, g] = args;
    if (sql.startsWith("SELECT bracket_id FROM")) return [[]];
    if (sql.startsWith("SELECT b.id FROM")) return [[...brackets.values()].filter((row) => row.guild_id === a && row.request_id === b && settings.has(row.id))];
    if (sql.startsWith("SELECT b.id, b.state")) return [[...brackets.values()].filter((row) => row.guild_id === a && row.event_id === b).map((row) => ({ ...row, settings: settings.get(row.id) }))];
    if (sql.startsWith("SELECT b.id, a.settings")) return [[...brackets.values()].filter((row) => row.guild_id === b && row.event_id === a && settings.get(row.id)?.rank)
      .map((row) => ({ id: row.id, settings: structuredClone(settings.get(row.id)) }))];
    if (sql.startsWith("SELECT b.state, a.settings")) {
      const row = brackets.get(a);
      return [row?.published && settings.has(a) ? [{ state: structuredClone(row.state), settings: structuredClone(settings.get(a)) }] : []];
    }
    if (sql.startsWith("SELECT id, guild_id")) return [[...brackets.values()].filter((row) => row.id === a && (!b || row.guild_id === b)).map((row) => structuredClone(row))];
    if (sql.startsWith("SELECT event_id FROM")) return [[brackets.get(a)].filter(Boolean)];
    if (sql.startsWith("SELECT settings FROM")) return [settings.has(a) ? [{ settings: structuredClone(settings.get(a)) }] : []];
    if (sql.startsWith("SELECT actor_id")) return [audit.filter((row) => row.bracket_id === a && (!b || row.id < b)).slice().reverse().slice(0, 26)];
    if (sql.startsWith("INSERT INTO event_brackets")) {
      brackets.set(a, { id: a, guild_id: b, event_id: c, request_id: d, revision: f, state: JSON.parse(g), published: 1, updated_at: new Date() }); return [{}];
    }
    if (sql.startsWith("INSERT INTO event_tournament_admin")) { settings.set(a, JSON.parse(b)); return [{}]; }
    if (sql.startsWith("UPDATE event_tournament_admin")) { settings.set(b, JSON.parse(a)); return [{}]; }
    if (sql.startsWith("UPDATE event_brackets")) { Object.assign(brackets.get(g), { state: JSON.parse(a), published: b, revision: c }); return [{}]; }
    assert.fail(sql);
  } };
  const connection = { ...db, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {} };
  db.getConnection = async () => connection;
  const overrides = { "@/lib/db": { getDbPool: () => db }, "@/lib/community-events": { publicCommunityEvent: async () => ({ settings: {
    startsAt: "2026-12-11T16:15:00.000Z", tournament: { lastDayStartsAt: "2026-12-12T14:30:00.000Z" },
  } }) }, "@/lib/brackets": { ensureBracketTables: async () => {},
    async auditBracket(_c, bracket_id, actor, operation, _before, new_state) { audit.push({ id: audit.length + 1, bracket_id, actor_id: actor.actorId, actor_name: actor.actorName, operation, new_state, created_at: new Date() }); } } };
  const samples = load("lib/valorant-rank.ts");
  const ranks = load("lib/tournament-ranks.ts", { ...overrides, "@/lib/valorant-rank": { ...samples,
    lookupValorantRank: async (tag) => samples.parseValorantRank(tag.startsWith("High") ? "Radiant : 600 RR [10]"
      : tag.startsWith("Low") ? "Silver 2 : 50 RR [-12]" : "Gold 1 : 50 RR [20]", new Date(Date.now()).toISOString()) } });
  return { service: load("lib/tournaments.ts", overrides), storage: load("lib/tournament-storage.ts", overrides), brackets, settings, audit, liveId, ranks };
}

test("a seeded match needs admin authorization before rank DMs and both captains before the veto", async (t) => {
  const token = process.env.WEBSITE_BOT_TOKEN;
  process.env.WEBSITE_BOT_TOKEN = "test-rank-links-only";
  t.after(() => { if (token === undefined) delete process.env.WEBSITE_BOT_TOKEN; else process.env.WEBSITE_BOT_TOKEN = token; });
  const { service, ranks, liveId, audit } = environment();
  await service.adoptTournament(owner, liveId);
  const tourney = await service.tournamentDetail(owner, liveId);
  const matchId = "u1m1";
  const scheduled = [...tourney.schedule.friday, ...tourney.schedule.saturday].find((slot) => slot.matchId === matchId);
  assert.ok(scheduled?.start);
  const start = Date.parse(scheduled.start);
  let now = start - 3 * 60 * 60_000;
  t.mock.method(Date, "now", () => now);
  const admin = (input) => ranks.tournamentRankAdmin(owner, liveId, input);
  const worker = (input) => ranks.tournamentRankWorker({ id: liveId, guildId, ...input });
  const match = tourney.matches.find((row) => row.id === matchId);
  const names = [match.teamA.name, match.teamB.name], captains = ["555555555555555551", "555555555555555552"];
  const rosters = names.map((name) => Array.from({ length: 5 }, (_, index) => `${name}Player${index + 1}#VLR`));
  for (const [side, team] of names.entries()) {
    await service.editTournament(owner, liveId, { action: "captain", team, captainId: captains[side] });
    const prior = (await admin({ op: "read" })).teams.find(({ name }) => name === team);
    await admin({ op: "roster", team, revision: prior.revision, players: rosters[side], substitute: null });
    await admin({ op: "refresh", team });
  }
  await assert.rejects(ranks.tournamentRankAdmin(keepOut, liveId, { op: "read" }), { status: 404 });
  await admin({ op: "automation", enabled: true });
  assert.deepEqual((await worker({ op: "tick" })).jobs, []);
  now = start - 119 * 60_000;
  await admin({ op: "automation", enabled: false });
  assert.deepEqual((await worker({ op: "tick" })).jobs, []);
  await admin({ op: "automation", enabled: true });
  const first = (await worker({ op: "tick" })).jobs;
  assert.equal(first.length, 2);
  assert.equal(first[0].kind, "review");
  assert.deepEqual(first.map(({ to }) => to), captains);
  assert.deepEqual((await worker({ op: "tick" })).jobs, []);
  const respond = (generation, side, change = {}) => ranks.captainRankAction({ id: liveId, guildId, matchId, generation, captainId: captains[side],
    choice: "accept", ...change });
  await assert.rejects(respond(first[0].generation, 0, { captainId: keepOut.actorId }), { status: 403 });
  await assert.rejects(respond(first[0].generation, 0, { choice: "swap", out: rosters[0][0], in: "HighPlayer#VLR" }), /above the opposing/);
  await respond(first[0].generation, 1);
  await respond(first[0].generation, 0, { choice: "swap", out: rosters[0][0], in: "LowPlayer#VLR" });
  await assert.rejects(respond(first[0].generation, 1), { status: 409 });
  const updated = (await worker({ op: "tick" })).jobs;
  assert.equal(updated.length, 2);
  assert.equal(updated[0].players[0].id, "LowPlayer#VLR");
  await respond(updated[0].generation, 0);
  await respond(updated[0].generation, 1);
  const confirmed = (await worker({ op: "tick" })).jobs;
  assert.deepEqual(confirmed.map(({ kind }) => kind), ["accepted", "accepted"]);
  for (const job of confirmed) await worker({ op: "receipt", matchId, generation: job.generation, side: job.side, kind: job.kind });
  now = start - 31 * 60_000;
  assert.deepEqual((await worker({ op: "tick" })).jobs, []);
  now = start - 30 * 60_000;
  const vetoes = (await worker({ op: "tick" })).jobs;
  assert.deepEqual(vetoes.map(({ kind }) => kind), ["veto", "veto"]);
  assert.notEqual(vetoes[0].token, vetoes[1].token);
  assert.ok(audit.some(({ operation }) => operation === "captain_rank_swap"));
});

test("tournament conversion preserves walkovers, active captain links and published access", async (t) => {
  const previous = process.env.WEBSITE_BOT_TOKEN;
  process.env.WEBSITE_BOT_TOKEN = "test-token-conversion-only";
  t.after(() => { if (previous === undefined) delete process.env.WEBSITE_BOT_TOKEN; else process.env.WEBSITE_BOT_TOKEN = previous; });
  const { service, storage, audit, liveId } = environment();
  const { id } = await service.createRehearsal(owner, randomUUID(), "Double elimination rehearsal", liveId);
  await service.editTournament(owner, id, { action: "roles", roleIds: operator.roleIds });
  const initial = await service.tournamentDetail(operator, id);
  await service.editTournament(operator, id, { action: "walkover", matchId: "u1m1", winner: "a",
    reason: "No-show", revision: initial.matchRevisions.u1m1, confirmReset: false });
  const prepared = await service.editTournament(operator, id, { action: "prepare", matchId: "u1m2" });
  const [a, b] = prepared.deliveries.map((side) => side.token);
  await service.captainTournament(a, { action: "ready" });
  const before = await service.tournamentDetail(operator, id);
  const conversion = { action: "convert-double", revision: before.revision };
  await assert.rejects(service.editTournament(keepOut, id, conversion), { status: 404 });
  await assert.rejects(service.editTournament(operator, id, { ...conversion, revision: initial.revision }), { status: 409 });
  await service.editTournament(operator, id, conversion);
  const after = await service.tournamentDetail(operator, id);
  assert.equal(after.published, before.published);
  assert.equal(after.state.format, "double");
  assert.deepEqual(after.state.entrants, before.state.entrants);
  assert.deepEqual(after.state.walkovers, { u1m1: "a" });
  assert.ok(after.matches.some((match) => match.id === "gf"));
  assert.equal(after.matchRevisions.u1m2, before.matchRevisions.u1m2);
  assert.equal((await storage.publicTournamentBroadcast(id, after.matches)).current.label, "Upper round 1 · Match 2");
  const captain = await service.captainTournament(b, { action: "ready" });
  assert.equal(captain.match.phase, "ban");
  assert.equal(captain.match.label, "Upper round 1 · Match 2");
  assert.equal(audit.find((entry) => entry.operation === "tournament_convert-double").actor_id, operator.actorId);
  const latest = await service.tournamentDetail(operator, id);
  await assert.rejects(service.editTournament(operator, id, { ...conversion, revision: latest.revision }), { status: 409 });
});

test("editable start times are scoped to the tournament and public countdowns only expose published timing", async () => {
  const { service, storage, settings } = environment();
  const { id } = await service.createRehearsal(owner, randomUUID(), "OBS countdown rehearsal");
  await service.editTournament(owner, id, { action: "roles", roleIds: operator.roleIds });
  const original = await service.tournamentDetail(operator, id);
  await service.editTournament(operator, id, { action: "convert-double", revision: original.revision });
  const before = await service.tournamentDetail(operator, id);
  const matchId = "l1m1";
  assert.ok(before.schedule.friday.some((row) => row.matchId === matchId));
  const startsAt = "2026-12-12T13:00:00.000Z";
  const matchStart = { action: "match-start", matchId, revision: before.revision, startsAt };
  await assert.rejects(service.editTournament(keepOut, id, matchStart), { status: 404 });
  await assert.rejects(service.editTournament(operator, id, { ...matchStart, revision: randomUUID() }), { status: 409 });
  await assert.rejects(service.editTournament(operator, id, { ...matchStart, startsAt: "2026-12-13T15:00:00.000Z" }), { status: 400 });
  await service.editTournament(operator, id, matchStart);
  const revised = await service.tournamentDetail(operator, id);
  assert.equal(revised.schedule.saturday.find((row) => row.matchId === matchId).start, startsAt);
  await service.editTournament(operator, id, { action: "broadcast-start", revision: revised.revision, startsAt });
  const timing = await storage.publicTournamentCountdowns(id);
  assert.deepEqual(Object.keys(timing).sort(), ["intermission", "serverTime", "startingSoon"]);
  assert.equal(timing.startingSoon.startsAt, startsAt);
  assert.equal(JSON.stringify(timing).includes(operator.actorId), false);
  const latest = await service.tournamentDetail(operator, id);
  await service.editTournament(operator, id, { ...matchStart, revision: latest.revision, startsAt: null });
  assert.equal(settings.get(id).matchStarts[matchId], undefined);
  assert.ok((await service.tournamentDetail(operator, id)).schedule.friday.some((row) => row.matchId === matchId));
  await service.editTournament(operator, id, { action: "sharing", enabled: false });
  assert.equal(await storage.publicTournamentCountdowns(id), null);
});

test("captain schedule notices use the effective time and revision without taking over OBS", async (t) => {
  const previous = process.env.WEBSITE_BOT_TOKEN;
  process.env.WEBSITE_BOT_TOKEN = "test-schedule-notice-secret";
  t.after(() => { if (previous === undefined) delete process.env.WEBSITE_BOT_TOKEN; else process.env.WEBSITE_BOT_TOKEN = previous; });
  const { service, storage, liveId, audit } = environment();
  const { id } = await service.adoptTournament(owner, liveId);
  const before = await service.tournamentDetail(owner, id);
  const match = before.matches[0];
  const matchId = match.id;
  await service.editTournament(owner, id, { action: "captain", team: match.teamA.name, captainId: operator.actorId });
  await service.editTournament(owner, id, { action: "captain", team: match.teamB.name, captainId: "555555555555555555" });
  const ready = await service.tournamentDetail(owner, id);
  const startsAt = "2026-12-12T13:00:00.000Z";
  await service.editTournament(owner, id, { action: "match-start", matchId, revision: ready.revision, startsAt });
  await assert.rejects(service.editTournament(owner, id, { action: "prepare-notice", matchId, revision: ready.revision }), /Refresh the schedule/);
  const saved = await service.tournamentDetail(owner, id);
  const notices = await service.editTournament(owner, id, { action: "prepare-notice", matchId, revision: saved.revision });
  assert.equal(notices.startsAt, startsAt);
  assert.equal(notices.deliveries.length, 2);
  const broadcast = async () => {
    const detail = await service.tournamentDetail(owner, id);
    return storage.publicTournamentBroadcast(id, detail.matches, detail.state);
  };
  const delivery = (side, noticeStartsAt) => service.editTournament(owner, id, {
    action: "delivery", matchId, side, generation: notices.generation, scheduledNotice: true, noticeStartsAt,
  });
  assert.equal((await broadcast()).matchStarts, undefined);
  await delivery(0, startsAt);
  assert.equal((await broadcast()).matchStarts, undefined);
  await delivery(1);
  assert.equal((await broadcast()).matchStarts, undefined);
  await delivery(1, startsAt);
  assert.deepEqual((await broadcast()).matchStarts, { [matchId]: startsAt });
  assert.doesNotMatch(JSON.stringify(await broadcast()), /555555555555555555|lobbyCode|noticeStartsAt/);
  const updated = await service.tournamentDetail(owner, id);
  assert.ok(!updated.focus);
  assert.deepEqual(updated.sessions.find((session) => session.id === matchId).delivered, [true, true]);
  const entry = audit.find((item) => item.operation === "tournament_prepare-notice");
  assert.deepEqual(entry.new_state, { matchId, startsAt });
  const newStart = "2026-12-12T13:30:00.000Z";
  await service.editTournament(owner, id, { action: "match-start", matchId, revision: updated.revision, startsAt: newStart });
  assert.equal((await broadcast()).matchStarts, undefined);
  await assert.rejects(delivery(0, startsAt), /match time changed/);
  const rescheduled = await service.tournamentDetail(owner, id);
  await service.editTournament(owner, id, { action: "prepare-notice", matchId, revision: rescheduled.revision });
  await delivery(0, newStart);
  assert.equal((await broadcast()).matchStarts, undefined);
  await delivery(1, newStart);
  assert.deepEqual((await broadcast()).matchStarts, { [matchId]: newStart });
});

test("public intermission follows the featured series and skips a completed or cancelled match", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-11T16:00:00.000Z"));
  const { service, storage, liveId, settings, brackets } = environment();
  const { id } = await service.adoptTournament(owner, liveId);
  await service.editTournament(owner, id, { action: "sharing", enabled: true });
  const { matches } = await service.tournamentDetail(owner, id);
  const [first, featured] = matches;
  const saved = settings.get(id);
  const sides = [featured.teamA, featured.teamB].map((team) => ({ ...team, captain: owner.actorId, ready: true }));
  sides[0].ban = "Abyss";
  sides[0].picks = ["Bind", "Haven"];
  sides[1].ban = "Corrode";
  sides[1].picks = ["Bind", "Lotus"];
  saved.focus = featured.id;
  saved.matches[featured.id] = { id: featured.id, label: featured.label, bestOf: featured.bestOf,
    started: true, generation: "private-generation", lobbyCode: "private-lobby-code", sides, mapScores: [] };
  const result = await storage.publicTournamentCountdowns(id, true);
  assert.equal(result.details.matchup.label, featured.label);
  assert.equal(result.details.matchup.status, "between-maps");
  assert.deepEqual(result.details.matchup.map, { number: 1, name: "Bind" });
  assert.deepEqual(result.details.matchup.teams[0], {
    name: featured.teamA.name, logoUrl: `/api/brackets/${id}/team-logos/${featured.teamA.seed}?team=${featured.teamA.name}`,
  });
  assert.equal(result.intermission, null);
  assert.doesNotMatch(JSON.stringify(result), /private-generation|private-lobby-code|captain|222222222222222222/);
  brackets.get(id).state.scores[featured.id] = { a: 1, b: 0 };
  assert.equal((await storage.publicTournamentCountdowns(id, true)).details.matchup.label, first.label);
  delete brackets.get(id).state.scores[featured.id];
  saved.matches[featured.id].canceled = true;
  const fallback = await storage.publicTournamentCountdowns(id, true);
  assert.equal(fallback.intermission.matchId, first.id);
  assert.equal(fallback.details.matchup.label, first.label);
  assert.equal(fallback.details.matchup.status, "next");
  brackets.get(id).published = 0;
  assert.equal(await storage.publicTournamentCountdowns(id, true), null);
});

test("two published intermission sources follow separate lanes and accept staff match assignments", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-11T16:00:00.000Z"));
  const { service, storage, liveId, brackets, audit } = environment();
  brackets.get(liveId).state.entrants.push("Echo", "Foxtrot", "Golf", "Hotel");
  const { id } = await service.adoptTournament(owner, liveId);
  await service.editTournament(owner, id, { action: "roles", roleIds: operator.roleIds });
  await service.editTournament(owner, id, { action: "sharing", enabled: true });
  const detail = await service.tournamentDetail(operator, id);
  assert.deepEqual(detail.intermissionMatches, { "1": null, "2": null });
  const lane1 = detail.schedule.friday.find((slot) => slot.lane === 1);
  const lane2 = detail.schedule.friday.find((slot) => slot.lane === 2);
  const stream = (streamId) => storage.publicTournamentCountdowns(id, true, streamId);
  assert.notEqual(lane1.matchId, lane2.matchId);
  assert.equal((await stream("1")).intermission.matchId, lane1.matchId);
  assert.equal((await stream("2")).intermission.matchId, lane2.matchId);
  const assignment = { action: "intermission-matches", revision: detail.revision, matches: { "1": null, "2": lane1.matchId } };
  await assert.rejects(service.editTournament(keepOut, id, assignment), { status: 404 });
  await assert.rejects(service.editTournament(operator, id, { ...assignment, matches: { "1": null, "2": "u9m9" } }), { status: 400 });
  await service.editTournament(operator, id, assignment);
  assert.equal((await stream("2")).intermission.matchId, lane1.matchId);
  assert.notEqual((await stream("1")).intermission?.matchId, lane1.matchId);
  assert.deepEqual((await service.tournamentDetail(operator, id)).intermissionMatches, assignment.matches);
  assert.equal(audit.at(-1).operation, "tournament_intermission-matches");
  await assert.rejects(service.editTournament(operator, id, assignment), /Refresh before assigning stream matchups/);
  await service.editTournament(operator, id, { action: "score", matchId: lane1.matchId, revision: detail.matchRevisions[lane1.matchId],
    score: { a: 1, b: 0 }, confirmReset: false });
  const finished = await stream("2");
  assert.equal(finished.details.matchup, null);
  assert.equal(finished.details.result.winner, "a");
  assert.deepEqual(finished.details.result.score, { a: 1, b: 0 });
  assert.deepEqual(finished.details.result.teams.map((team) => team.name), lane1.teams);
  assert.ok((await stream("1")).details.matchup);
  assert.notEqual((await stream("1")).intermission?.matchId, lane1.matchId);
  await service.editTournament(owner, id, { action: "sharing", enabled: false });
  assert.equal(await stream("1"), null);
  assert.equal(await stream("2"), null);
});

test("animated intermissions expose lane-specific matchups, corrected bracket results and only published data", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-11T16:15:00.000Z"));
  const { service, storage, liveId: id, brackets, settings } = environment();
  brackets.get(id).state.entrants.push("Echo", "Foxtrot", "Golf", "Hotel");
  await service.adoptTournament(owner, id);
  await service.editTournament(owner, id, { action: "sharing", enabled: true });
  const { matches, schedule } = await service.tournamentDetail(owner, id);
  const [running, next] = schedule.friday.filter((slot) => slot.lane === 1);
  const other = schedule.friday.find((slot) => slot.lane === 2);
  const match = matches.find((entry) => entry.id === running.matchId);
  const saved = settings.get(id);
  saved.intermissionMatches = { "1": match.id, "2": null };
  saved.matches[match.id] = { id: match.id, label: match.label, bestOf: match.bestOf, started: true,
    lobbyCode: "PRIVATE-LOBBY", generation: "private-generation", mapScores: [],
    sides: [match.teamA, match.teamB].map((team) => ({ ...team, captain: owner.actorId, ready: true })) };

  const route = load("app/api/brackets/[id]/countdowns/route.ts", { "@/lib/tournament-storage": storage });
  const get = (query) => route.GET(new Request(`https://xenon.test/api/brackets/${id}/countdowns?${query}`), { params: Promise.resolve({ id }) });
  const read = async (stream) => {
    const response = await get(`view=animated-intermission&stream=${stream}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    return (await response.json()).details;
  };
  const first = await read("1");
  assert.equal(first.matchup.status, "between-maps");
  assert.deepEqual(first.matchup.teams.map((team) => team.name), running.teams);
  assert.match(first.matchup.teams[0].logoUrl, /team-logos/);
  assert.deepEqual(first.rotation.next.teams.map((team) => team.name), next.teams);
  assert.deepEqual((await read("2")).rotation.next.teams.map((team) => team.name), other.teams);
  assert.equal(first.rotation.bracket.finalBestOf, 3);
  assert.equal(first.rotation.bracket.teamCount, 8);
  assert.doesNotMatch(JSON.stringify(first), /PRIVATE-LOBBY|private-generation|captain|222222222222222222/);
  assert.equal((await get("view=animated-intermission")).status, 404);
  assert.equal((await get("view=animated-intermission&stream=3")).status, 404);

  const scores = brackets.get(id).state.scores;
  scores[match.id] = { a: 1, b: 0 };
  assert.equal((await read("1")).result.winner, "a");
  scores[match.id] = { a: 0, b: 1 };
  const corrected = await read("1");
  assert.equal(corrected.matchup, null);
  assert.equal(corrected.result.winner, "b");
  const card = corrected.rotation.bracket.pages.flatMap((page) => page.matches).find((entry) => entry.id === match.id);
  assert.deepEqual(card.score, { a: 0, b: 1 });
  assert.equal(card.winner, "b");
  assert.deepEqual(corrected.rotation.next.teams.map((team) => team.name), next.teams);
  assert.equal((await (await get("view=intermission&stream=1")).json()).details.rotation, undefined);
  await service.editTournament(owner, id, { action: "sharing", enabled: false });
  assert.equal((await get("view=animated-intermission&stream=1")).status, 404);
});

test("manual captain links stay private while each OBS veto follows its own match", async (t) => {
  const previous = process.env.WEBSITE_BOT_TOKEN;
  process.env.WEBSITE_BOT_TOKEN = "test-veto-link-manual-only";
  t.after(() => { if (previous === undefined) delete process.env.WEBSITE_BOT_TOKEN; else process.env.WEBSITE_BOT_TOKEN = previous; });
  const { service, storage, liveId, audit } = environment();
  const { id } = await service.adoptTournament(owner, liveId);
  await service.editTournament(owner, id, { action: "roles", roleIds: operator.roleIds });
  for (const [index, team] of ["Alpha", "Bravo", "Charlie", "Delta"].entries()) {
    await service.editTournament(owner, id, { action: "captain", team, captainId: String(811111111111111111n + BigInt(index)) });
  }
  await service.editTournament(owner, id, { action: "sharing", enabled: true });
  const { revision } = await service.tournamentDetail(operator, id);
  await service.editTournament(operator, id, { action: "intermission-matches", revision, matches: { "1": "u1m1", "2": "u1m2" } });
  const action = { action: "veto-links", matchId: "u1m2" };
  await assert.rejects(service.editTournament(keepOut, id, action), { status: 404 });
  const shown = await service.editTournament(operator, id, action);
  const [a, b] = shown.deliveries.map((side) => side.token);
  assert.notEqual(a, b);
  assert.deepEqual((await service.editTournament(operator, id, action)).deliveries.map((side) => side.token), [a, b]);
  assert.deepEqual(audit.at(-1).new_state, { matchId: "u1m2" });
  assert.equal(audit.at(-1).operation, "tournament_veto-links");
  const detail = await service.tournamentDetail(operator, id);
  assert.equal(detail.focus, undefined);
  assert.deepEqual(detail.sessions.find((match) => match.id === "u1m2").delivered, [false, false]);
  await service.editTournament(operator, id, { action: "lobby", matchId: "u1m2", code: "PRIVATE-LOBBY" });
  await service.captainTournament(a, { action: "ready" });
  await service.captainTournament(b, { action: "ready" });
  await service.captainTournament(a, { action: "ban", map: "Bind" });
  const first = await storage.publicTournamentCountdowns(id, true, "1");
  const second = await storage.publicTournamentCountdowns(id, true, "2");
  assert.equal(first.details.veto, null);
  assert.equal(second.details.veto.id, "u1m2");
  assert.equal(second.details.veto.sides[0].banned, true);
  assert.equal(second.details.veto.sides[0].ban, undefined);
  assert.doesNotMatch(JSON.stringify(second), /PRIVATE-LOBBY|81111111111111111\d|token|generation/);
  await service.captainTournament(b, { action: "ban", map: "Corrode" });
  assert.equal((await storage.publicTournamentCountdowns(id, true, "2")).details.veto.sides[0].ban, "Bind");
  await service.editTournament(operator, id, { action: "sharing", enabled: false });
  assert.equal(await storage.publicTournamentCountdowns(id, true, "2"), null);
});

test("private rehearsal copies bracket layout, scopes access, runs both captains, and returns OBS to the bracket with the map result", async (t) => {
  const previousToken = process.env.WEBSITE_BOT_TOKEN;
  process.env.WEBSITE_BOT_TOKEN = "test-token-rehearsal-only";
  t.after(() => { if (previousToken === undefined) delete process.env.WEBSITE_BOT_TOKEN; else process.env.WEBSITE_BOT_TOKEN = previousToken; });
  const { service, storage, brackets, settings, audit, liveId } = environment();
  const liveBefore = structuredClone(brackets.get(liveId));
  const request = randomUUID();
  const { id } = await service.createRehearsal(owner, request, "Studio rehearsal", liveId);
  assert.equal((await service.createRehearsal(owner, request, "Studio rehearsal", liveId)).id, id);
  assert.deepEqual((await service.listTournaments(operator)).tournaments, []);
  await service.editTournament(owner, id, { action: "roles", roleIds: operator.roleIds });
  assert.deepEqual((await service.listTournaments(operator)).tournaments.map((row) => row.id), [id]);
  await assert.rejects(service.tournamentDetail(keepOut, id), { status: 404 });
  await assert.rejects(service.editTournament(operator, id, { action: "roles", roleIds: keepOut.roleIds }), { status: 403 });
  const before = await service.tournamentDetail(operator, id);
  await assert.rejects(service.editTournament(operator, id, { action: "entrants", revision: before.revision, entrants: before.state.entrants.slice(1) }), /Keep every existing entrant/);
  const entrants = [...before.state.entrants].reverse();
  await service.editTournament(operator, id, { action: "entrants", revision: before.revision, entrants });
  const first = (await service.tournamentDetail(operator, id)).matches.find((match) => match.ready);
  const matchId = first.id;
  assert.ok(first.teamA.name.startsWith("Test Team"));
  const prepared = await service.editTournament(operator, id, { action: "prepare", matchId });
  const [a, b] = prepared.deliveries.map((side) => side.token);
  const observe = async () => storage.publicTournamentBroadcast(id, (await service.tournamentDetail(owner, id)).matches);
  assert.equal((await observe()).current.phase, "ready");
  assert.notEqual(a, b);
  await assert.rejects(service.captainTournament(a.replace(/.$/, a.endsWith("A") ? "B" : "A"), { action: "ready" }), { status: 404 });
  await assert.rejects(service.captainTournament(a, { action: "ban", map: "Bind" }), { status: 409 });
  assert.equal((await service.captainTournament(a, { action: "ready" })).match.phase, "ready");
  await service.captainTournament(b, { action: "ready" });
  const firstBan = await service.captainTournament(a, { action: "ban", map: "Bind" });
  assert.equal(firstBan.match.sides[0].ban, undefined);
  assert.equal((await observe()).current.sides[0].ban, undefined);
  await service.captainTournament(b, { action: "ban", map: "Corrode" });
  await assert.rejects(service.captainTournament(b, { action: "rank", maps: ["Bind", "Haven"], agentVote: true }), { status: 400 });
  await service.captainTournament(a, { action: "rank", maps: ["Haven", "Abyss"], agentVote: true });
  assert.equal((await observe()).current.sides[0].picks, undefined);
  assert.equal((await service.captainTournament(b, { action: "rank", maps: ["Abyss", "Haven"], agentVote: true })).match.phase, "agents");
  await assert.rejects(service.editTournament(operator, id, { action: "lobby", matchId, code: "LIVE123" }), /dummy lobby code/);
  await service.editTournament(operator, id, { action: "lobby", matchId, code: "TEST-LOBBY" });
  assert.equal((await service.captainTournament(a, { action: "read" })).lobbyCode, null);
  await service.captainTournament(a, { action: "agents", agents: ["Hush", "Jett"] });
  assert.equal((await observe()).current.sides[0].agents, undefined);
  const complete = await service.captainTournament(b, { action: "agents", agents: ["Veto", "Neon"] });
  assert.equal(complete.lobbyCode, "TEST-LOBBY");
  assert.deepEqual(complete.match.maps, ["Haven"]);
  assert.doesNotMatch(JSON.stringify(await observe()), /TEST-LOBBY|account|lobbyCode|\.\d\./);
  await service.editTournament(operator, id, { action: "begin", matchId });
  assert.equal((await observe()).current.phase, "playing");
  const revision = (await service.tournamentDetail(owner, id)).revision;
  await service.editTournament(operator, id, { action: "map-result", matchId, revision, game: 1, score: { a: 13, b: 8 } });
  const broadcast = await observe();
  assert.equal(broadcast.current, null);
  assert.deepEqual(broadcast.previous.map, { name: "Haven", a: 13, b: 8 });
  assert.equal((await service.captainTournament(b, { action: "read" })).lobbyCode, null);
  assert.equal(settings.get(id).rehearsal, true);
  assert.ok(audit.some((entry) => entry.actor_id === operator.actorId && entry.operation === "tournament_map-result"));
  assert.doesNotMatch(JSON.stringify(audit), /TEST-LOBBY/);
  for (let index = 0; index < 20; index++) await service.editTournament(operator, id, { action: "overview" });
  const latest = await service.tournamentDetail(operator, id);
  assert.equal(latest.history.length, 25);
  assert.equal((await service.tournamentHistory(operator, id, latest.historyNext)).history.at(-1).action, "rehearsal_created");
  await assert.rejects(service.tournamentHistory(keepOut, id, latest.historyNext), { status: 404 });
  assert.deepEqual(brackets.get(liveId), liveBefore);
});

test("editing map scores can shorten or reopen a completed series with confirmation", async (t) => {
  const previous = process.env.WEBSITE_BOT_TOKEN;
  process.env.WEBSITE_BOT_TOKEN = "test-token-score-edit-only";
  t.after(() => { if (previous === undefined) delete process.env.WEBSITE_BOT_TOKEN; else process.env.WEBSITE_BOT_TOKEN = previous; });
  const { service, audit } = environment();
  const { id } = await service.createRehearsal(owner, randomUUID(), "Score corrections");
  const detail = () => service.tournamentDetail(owner, id);
  const series = async (matchId, score, confirmReset = false) => service.editTournament(owner, id, {
    action: "score", matchId, revision: (await detail()).matchRevisions[matchId], score, confirmReset,
  });
  await series("u1m1", { a: 1, b: 0 });
  await series("u1m2", { a: 1, b: 0 });
  const matchId = "u2m1";
  const prepared = await service.editTournament(owner, id, { action: "prepare", matchId });
  const [a, b] = prepared.deliveries.map((side) => side.token);
  await service.captainTournament(a, { action: "ready" });
  await service.captainTournament(b, { action: "ready" });
  await service.captainTournament(a, { action: "ban", map: "Bind" });
  await service.captainTournament(b, { action: "ban", map: "Corrode" });
  await service.captainTournament(a, { action: "rank", maps: ["Haven", "Abyss"], agentVote: false });
  await service.captainTournament(b, { action: "rank", maps: ["Lotus", "Abyss"], agentVote: false });
  await service.editTournament(owner, id, { action: "lobby", matchId, code: "TEST-CORRECTION" });
  const pickSides = (choices) => ({ action: "sides", choices });
  const waiting = await service.captainTournament(a, { action: "read" });
  assert.equal(waiting.match.phase, "sides");
  assert.equal(waiting.lobbyCode, null);
  const aPick = waiting.match.mapOrder.find((map) => map.pickedBy === 0).name;
  const bPick = waiting.match.mapOrder.find((map) => map.pickedBy === 1).name;
  const decider = waiting.match.mapOrder.find((map) => map.pickedBy === null).name;
  await assert.rejects(service.editTournament(owner, id, { action: "begin", matchId }), /Complete the veto/);
  await assert.rejects(service.captainTournament(a, pickSides({ [aPick]: "attack" })), { status: 400 });
  await assert.rejects(service.captainTournament(a, pickSides({ [decider]: "attack" })), { status: 400 });
  const locked = await service.captainTournament(a, pickSides({ [bPick]: "defend" }));
  assert.equal(locked.match.sides[0].startingSidesSubmitted, true);
  assert.equal(locked.match.sides[1].startingSidesSubmitted, false);
  assert.equal(locked.match.mapOrder.some((map) => map.defend), false);
  assert.equal(locked.lobbyCode, null);
  await service.captainTournament(a, pickSides({ [bPick]: "defend" }));
  assert.equal(audit.filter((entry) => entry.operation === "captain_sides").length, 1);
  await assert.rejects(service.captainTournament(a, pickSides({ [bPick]: "attack" })), { status: 409 });
  const complete = await service.captainTournament(b, pickSides({ [aPick]: "defend" }));
  assert.equal(complete.match.phase, "complete");
  assert.equal(complete.lobbyCode, "TEST-CORRECTION");
  assert.equal(complete.match.mapOrder.find((map) => map.name === aPick).defend, complete.match.sides[1].name);
  assert.equal(complete.match.mapOrder.find((map) => map.name === bPick).defend, complete.match.sides[0].name);
  assert.equal(complete.match.mapOrder.find((map) => map.name === decider).attack, undefined);
  assert.deepEqual((await detail()).sessions.find((session) => session.id === matchId).mapOrder, complete.match.mapOrder);
  await service.editTournament(owner, id, { action: "begin", matchId });
  const mapScore = async (game, score, confirmReset = false) => service.editTournament(owner, id, {
    action: "map-result", matchId, revision: (await detail()).matchRevisions[matchId], game, score, confirmReset,
  });
  const maps = (value) => value.sessions.find((session) => session.id === matchId).mapScores;
  await mapScore(1, { a: 13, b: 5 });
  await mapScore(2, { a: 8, b: 13 });
  await mapScore(3, { a: 13, b: 9 });
  assert.deepEqual((await detail()).state.scores[matchId], { a: 2, b: 1 });
  await assert.rejects(mapScore(2, { a: 13, b: 8 }), /Confirm removal/);
  assert.equal(maps(await detail()).length, 3);
  await mapScore(2, { a: 13, b: 8 }, true);
  const shortened = await detail();
  assert.deepEqual(shortened.state.scores[matchId], { a: 2, b: 0 });
  assert.equal(maps(shortened).length, 2);
  assert.deepEqual(audit.at(-1).new_state.previousRounds, { a: 8, b: 13 });
  assert.equal(audit.at(-1).new_state.removedMaps.length, 1);

  await mapScore(1, { a: 6, b: 13 });
  const reopened = await detail();
  assert.equal(reopened.matches.find((match) => match.id === matchId).complete, false);
  assert.deepEqual(reopened.state.scores[matchId], { a: 1, b: 1 });
  await series(matchId, { a: 1, b: 1 });
  assert.deepEqual(maps(await detail()), maps(reopened));
  await mapScore(3, { a: 9, b: 13 });
  assert.deepEqual((await detail()).state.scores[matchId], { a: 1, b: 2 });
  await assert.rejects(series(matchId, { a: 0, b: 2 }), /clears the saved map scores/);
  await series(matchId, { a: 0, b: 2 }, true);
  const overridden = await detail();
  assert.deepEqual(maps(overridden), []);
  assert.deepEqual(overridden.state.scores[matchId], { a: 0, b: 2 });
});

test("ranked preferences respect bans, higher seed breaks ties, and a single no vote skips team agent bans", () => {
  const sides = [{ name: "Alpha", seed: 1, captain: owner.actorId }, { name: "Bravo", seed: 2, captain: operator.actorId }];
  const match = { id: "q1", label: "Quarter-final", bestOf: 5, sides };
  for (const side of [0, 1]) veto.applyVetoAction(match, side, { action: "ready" });
  veto.applyVetoAction(match, 0, { action: "ban", map: "Corrode" });
  veto.applyVetoAction(match, 1, { action: "ban", map: "Sunset" });
  veto.applyVetoAction(match, 0, { action: "rank", maps: ["Haven", "Bind"], agentVote: true });
  veto.applyVetoAction(match, 1, { action: "rank", maps: ["Haven", "Abyss"], agentVote: false });
  assert.equal(veto.vetoPhase(match), "sides");
  const maps = veto.vetoMaps(match);
  assert.equal(new Set(maps).size, 5);
  assert.deepEqual(maps.slice(0, 3), ["Haven", "Abyss", "Bind"]);
  const order = veto.vetoSummary(match).mapOrder;
  assert.deepEqual(order.map((map) => map.pickedBy), [0, 1, 0, 1, null]);
  assert.throws(() => veto.applyVetoAction(match, 0, { action: "sides", choices: { Abyss: "attack" } }), { status: 400 });
  veto.applyVetoAction(match, 0, { action: "sides", choices: { [maps[3]]: "defend", [maps[1]]: "attack" } });
  assert.equal(veto.vetoPhase(match), "sides");
  veto.applyVetoAction(match, 1, { action: "sides", choices: { [maps[0]]: "attack", [maps[2]]: "defend" } });
  assert.equal(veto.vetoPhase(match), "complete");
  assert.deepEqual(veto.vetoSummary(match).mapOrder[0], { name: "Haven", pickedBy: 0, attack: "Bravo", defend: "Alpha" });
  const legacy = { ...match, startingSides: undefined, sides: [...match.sides].reverse() };
  assert.equal(veto.vetoPhase(legacy), "complete");
  assert.deepEqual(veto.vetoMaps(legacy), maps);
  assert.deepEqual(veto.vetoSummary(legacy).mapOrder.map((map) => map.pickedBy), [1, 0, 1, 0, null]);
  assert.equal(veto.vetoAction.safeParse({ action: "sides", choices: { Haven: "spectate" } }).success, false);
  assert.equal(veto.vetoAction.safeParse({ action: "sides", choices: { Invalid: "attack" } }).success, false);
  assert.equal(veto.vetoSummary(match).agentBanEnabled, false);
  assert.equal(veto.vetoAction.safeParse({ action: "agents", agents: ["Hush", "Hush"] }).success, false);
});

test("staff can set a Grand Final for late Saturday before the finalists are confirmed", async () => {
  const { service, liveId } = environment();
  const { id } = await service.createRehearsal(owner, randomUUID(), "Late final", liveId);
  const initial = await service.tournamentDetail(owner, id);
  await service.editTournament(owner, id, { action: "convert-double", revision: initial.revision });
  const before = await service.tournamentDetail(owner, id);
  const edit = { action: "match-start", matchId: "gf", revision: before.revision, startsAt: "2026-12-12T21:30:00.000Z" };
  await assert.rejects(service.editTournament(owner, id, { ...edit, startsAt: "2026-12-12T22:30:00.000Z" }), { status: 400 });
  await service.editTournament(owner, id, edit);
  const after = await service.tournamentDetail(owner, id);
  const final = after.schedule.saturday.find((row) => row.matchId === "gf");
  assert.equal(final.status, "awaiting teams");
  assert.equal(final.start, edit.startsAt);
  assert.equal(final.end, "2026-12-12T23:50:00.000Z");
});

test("tournament staff save a scoped schedule, assign admins and record a walkover privately", async () => {
  const { service, storage, settings } = environment();
  const { id } = await service.createRehearsal(owner, randomUUID(), "Schedule rehearsal");
  await service.editTournament(owner, id, { action: "roles", roleIds: operator.roleIds });
  let detail = await service.tournamentDetail(operator, id);
  assert.equal(detail.schedule.config.fridayStart, "2026-12-11T16:15:00.000Z");
  assert.equal(detail.schedule.saturday[0].start, "2026-12-12T14:30:00.000Z");
  await service.editTournament(operator, id, { action: "entrants", revision: detail.revision,
    entrants: [...detail.state.entrants, "Test Team 5", "Test Team 6", "Test Team 7", "Test Team 8"] });
  detail = await service.tournamentDetail(operator, id);
  const schedule = { ...detail.schedule.config, adminA: { id: owner.actorId, name: "Test Match Admin A" },
    adminB: { id: operator.actorId, name: "Test Match Admin B" }, bo1Minutes: 40 };
  await assert.rejects(service.editTournament(keepOut, id, { action: "schedule", revision: detail.revision, schedule }), { status: 404 });
  await service.editTournament(operator, id, { action: "schedule", revision: detail.revision, schedule });
  detail = await service.tournamentDetail(operator, id);
  assert.equal(settings.get(id).schedule.bo1Minutes, 40);
  assert.equal(detail.schedule.friday[0].admin.name, "Test Match Admin A");
  const matchId = detail.schedule.friday[0].matchId;
  const concurrent = detail.schedule.friday[1].matchId;
  const concurrentResult = { action: "score", matchId: concurrent, revision: detail.matchRevisions[concurrent], score: { a: 1, b: 0 }, confirmReset: false };
  await service.editTournament(operator, id, { action: "walkover", matchId, revision: detail.matchRevisions[matchId], winner: "a", reason: "Rehearsal no-show", confirmReset: false });
  detail = await service.tournamentDetail(operator, id);
  assert.equal(detail.schedule.friday.length, 3);
  assert.ok(detail.schedule.skipped.some((row) => row.matchId === matchId && row.status === "walkover"));
  assert.equal(detail.history[0].reason, "Rehearsal no-show");
  assert.doesNotMatch(JSON.stringify(await storage.publicTournamentBroadcast(id, detail.matches)), /Test Match Admin|Rehearsal no-show|friday/);
  await service.editTournament(owner, id, concurrentResult);
  await assert.rejects(service.editTournament(operator, id, concurrentResult), /This match changed/);
  assert.equal((await service.tournamentDetail(owner, id)).schedule.friday.find((row) => row.matchId === concurrent).status, "completed");
});
