const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");
const contract = load("lib/valorant-team-contract.ts");
const { resolveBracket, lockCheckInSeeds, requireFinalCheckInSeeds } = load("lib/bracket-contract.ts");

const event = { status: "announced", startsAt: "2026-12-11T16:00:00.000Z", tournament: {
  signupClosesAt: "2026-12-10T21:55:00.000Z", checkInOpensAt: "2026-12-11T15:00:00.000Z",
  checkInOnTimeClosesAt: "2026-12-11T15:30:00.000Z", checkInLateClosesAt: "2026-12-11T15:45:00.000Z",
} };
const actor = { guildId: "111111111111111111", actorId: "222222222222222222", actorName: "Organiser" };
const captain = { id: "333333333333333333", guildId: actor.guildId, username: "captain", member: true };
const identity = { voterHash: "browser", networkHash: "network" };
const roster = { entryType: "team", players: ["One", "Two", "Three", "Four", "Five"].map((n) => ({ riotId: `${n}#XEN`, trackerUrl: null })), substitute: null };
const checkIn = { revision: "b80062b2-e76d-4e69-b185-7266040d2ff0", checkedAt: "2026-12-11T15:01:00.000Z", reason: null, source: "captain" };

function fixture() {
  let state = { name: "Xenon 5v5", format: "single", entrants: ["Alpha", "Bravo", "Charlie", "Delta"], roundBestOf: 1, finalBestOf: 3, scores: {}, acceptingTeams: true };
  let intake = 1;
  const participants = ["Delta", "Charlie", "Bravo", "Alpha", "Pending", "Partial", "Withdrawn"].map((team_name) => ({ team_name, roster: structuredClone(roster) }));
  participants[4].roster.lateRequest = { status: "pending", requestedAt: "2026-12-11T12:00:00.000Z" };
  participants[5].roster.players.pop();
  participants[6].roster.withdrawal = { status: "withdrawn", reason: "Captain withdrew the team", at: "2026-12-11T14:00:00.000Z" };
  const audit = [];
  const db = { async execute(sql, args = []) {
    if (sql.includes("SELECT i.signup_open, e.settings")) return [[{ signup_open: intake, settings: event, manually_closed: Number(Boolean(state.intakeClosedManually)) }]];
    if (sql.startsWith("SELECT signup_open, bracket_id")) return [[{ signup_open: intake, bracket_id: "linked", manually_closed: Number(Boolean(state.intakeClosedManually)) }]];
    if (sql.startsWith("SELECT bracket_id FROM valorant_team_intake")) return [[{ bracket_id: "linked" }]];
    if (sql.startsWith("SELECT b.id,")) return [state.checkInSeeding ? [{ id: "linked", finalized: Number(Boolean(state.checkInSeeding.finalizedAt)) }] : []];
    if (sql.startsWith("SELECT reference_code")) return [[]];
    if (sql.startsWith("SELECT state, published")) return [[{ state: structuredClone(state), published: 0 }]];
    if (sql.startsWith("SELECT team_name, roster")) return [structuredClone(participants)];
    if (sql.startsWith("UPDATE event_brackets")) { state = JSON.parse(args[0]); return [[]]; }
    if (sql.startsWith("UPDATE valorant_team_intake SET signup_open")) { intake = args[0]; return [[]]; }
    if (sql.startsWith("INSERT INTO event_bracket_audit")) { audit.push(args); return [[]]; }
    assert.fail(sql);
  } };
  const overrides = { "@/lib/db": { getDbPool: () => db }, "@/lib/valorant-team-storage": { ensureValorantTeamIntake: async () => {} },
    "@/lib/valorant-captain": { captainVerifierConfigured: () => true }, "@/lib/community-events": {
      communityEventTransaction: (_id, run) => run(db, { settings: event }), decodeEventSettings: (settings) => settings,
    } };
  return { service: load("lib/valorant-seeding.ts", overrides), teams: load("lib/valorant-teams.ts", overrides), db, participants, audit, get state() { return state; } };
}

test("manual closure takes effect in the public status and both signup write phases before the late deadline", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-11T14:30:00Z"));
  const f = fixture();
  const payload = contract.teamSignupSchema.parse({ teamName: "Console", captainDiscord: "captain", captainIndex: 0, logo: null,
    players: roster.players.map((player) => player.riotId), requestId: "7d737645-6614-4a0b-9e21-6efc7cc9066f" });
  assert.equal((await f.teams.publicTeamSignupStatus()).lateRequestOpen, true);
  await f.teams.setValorantTeamIntake(actor, false);
  assert.deepEqual(await f.teams.publicTeamSignupStatus(), { available: true, open: false, lateRequestOpen: false });
  await assert.rejects(f.teams.prepareTeamSignup(payload, "hash", identity), /window is closed/);
  await assert.rejects(f.teams.registerValorantTeam(payload, captain, null, "hash", identity), /window is closed/);
  await f.teams.setValorantTeamIntake(actor, true);
  assert.equal((await f.teams.publicTeamSignupStatus()).lateRequestOpen, true);
});

test("the provisional bracket retains original seeds until the cutoff and the final bracket repacks checked-in teams and byes", async (t) => {
  let now = Date.parse("2026-12-11T14:55:00Z");
  t.mock.method(Date, "now", () => now);
  const f = fixture();
  await assert.rejects(f.service.manageValorantSeeding(actor, "generate"), /Close public signups/);
  await f.teams.setValorantTeamIntake(actor, false);
  assert.deepEqual(await f.service.manageValorantSeeding(actor, "generate"), { finalized: false });
  assert.deepEqual(f.state.entrants, ["Alpha", "Bravo", "Charlie", "Delta"]);
  assert.throws(() => requireFinalCheckInSeeds(f.state), /Finalise/);
  f.participants[0].roster.checkIn = checkIn;
  f.participants[3].roster.checkIn = checkIn;
  f.participants[5].roster.checkIn = checkIn;
  now = Date.parse("2026-12-11T15:44:59.999Z");
  assert.deepEqual(await f.service.manageValorantSeeding(actor, "due"), { finalized: false });
  assert.deepEqual(f.state.entrants, ["Alpha", "Bravo", "Charlie", "Delta"]);
  now += 1;
  assert.deepEqual(await f.service.manageValorantSeeding(actor, "due"), { finalized: true });
  assert.deepEqual(f.state.entrants, ["Alpha", "Delta"]);
  assert.equal(resolveBracket(f.state).matches.length, 1);
  assert.equal(f.audit.filter((row) => row[3] === "checkin_seeds_finalised").length, 1);
  await f.service.manageValorantSeeding(actor, "due");
  assert.equal(f.audit.filter((row) => row[3] === "checkin_seeds_finalised").length, 1);
  f.participants[2].roster.checkIn = checkIn;
  await f.service.reseedAfterCheckIn(f.db, "linked", actor, event);
  assert.deepEqual(f.state.entrants, ["Alpha", "Bravo", "Delta"]);
  assert.ok(resolveBracket(f.state).matches.some((match) => match.autoAdvance && match.winner.name === "Alpha"));
  lockCheckInSeeds(f.state);
  await assert.rejects(f.service.reseedAfterCheckIn(f.db, "linked", actor, event), /Match play has locked/);
});
