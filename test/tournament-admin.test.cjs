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
  return { service: load("lib/tournaments.ts", overrides), storage: load("lib/tournament-storage.ts", overrides), brackets, settings, audit, liveId };
}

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

test("ranked preferences respect bans, higher seed breaks ties, and a single no vote skips team agent bans", () => {
  const sides = [{ name: "Alpha", seed: 1, captain: owner.actorId }, { name: "Bravo", seed: 2, captain: operator.actorId }];
  const match = { id: "q1", label: "Quarter-final", bestOf: 5, sides };
  for (const side of [0, 1]) veto.applyVetoAction(match, side, { action: "ready" });
  veto.applyVetoAction(match, 0, { action: "ban", map: "Corrode" });
  veto.applyVetoAction(match, 1, { action: "ban", map: "Sunset" });
  veto.applyVetoAction(match, 0, { action: "rank", maps: ["Haven", "Bind"], agentVote: true });
  veto.applyVetoAction(match, 1, { action: "rank", maps: ["Haven", "Abyss"], agentVote: false });
  assert.equal(veto.vetoPhase(match), "complete");
  const maps = veto.vetoMaps(match);
  assert.equal(new Set(maps).size, 5);
  assert.deepEqual(maps.slice(0, 3), ["Haven", "Abyss", "Bind"]);
  assert.equal(veto.vetoSummary(match).agentBanEnabled, false);
  assert.equal(veto.vetoAction.safeParse({ action: "agents", agents: ["Hush", "Hush"] }).success, false);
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
