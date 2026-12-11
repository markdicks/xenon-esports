const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const load = require("./load-typescript.cjs");
const contract = load("lib/valorant-team-contract.ts");

function entry() {
  return {
    teamName: "Demo Roster",
    players: ["https://tracker.gg/valorant/profile/riot/First%20Player%23TEST/overview?platform=pc", "PlayerTwo#222", "PlayerThree#333", "PlayerFour#444", "PlayerFive#555"],
    captainIndex: 2, captainDiscord: "@captain.test", logo: null, requestId: randomUUID(),
  };
}

test("a Tracker profile and a typed Riot ID resolve to the same player, and roster size and captain are enforced", () => {
  const input = entry();
  const parsed = contract.teamSignupSchema.parse(input);
  assert.equal(parsed.players[0].riotId, "First Player#TEST");
  assert.equal(parsed.players[0].trackerUrl, "https://tracker.gg/valorant/profile/riot/First%20Player%23TEST/overview");
  assert.equal(parsed.captainDiscord, "captain.test");
  assert.equal(contract.teamSignupSchema.safeParse({ ...input, captainIndex: 5 }).success, false);
  assert.equal(contract.teamSignupSchema.safeParse({ ...input, players: [] }).success, false);
  input.players[4] = "first player#test";
  assert.match(contract.teamSignupSchema.safeParse(input).error.issues[0].message, /different Riot ID/);
  for (const value of ["https://tracker.gg.evil.example/valorant/profile/riot/First%23TEST", "https://tracker.gg/valorant/profile/riot/First%23TEST/stats", "First#"]) {
    assert.equal(contract.teamPlayerSchema.safeParse(value).success, false);
  }
});

test("solo and partial rosters are valid, while a substitute cannot count as a starter or appear twice", () => {
  const input = entry();
  const solo = contract.teamSignupSchema.parse({ ...input, entryType: "solo", teamName: "", players: ["SoloPlayer#XEN"], captainIndex: 0 });
  assert.equal(contract.valorantRosterSummary(solo).seeded, false);
  assert.equal(contract.teamSignupSchema.safeParse({ ...input, entryType: "solo" }).success, false);
  const partial = contract.teamSignupSchema.parse({ ...input, players: input.players.slice(0, 3), substitute: "BenchPlayer#XEN" });
  assert.deepEqual(contract.valorantRosterSummary(partial), { entryType: "team", starterCount: 3, seeded: false, hasSubstitute: true });
  assert.equal(contract.teamSignupSchema.safeParse({ ...input, players: input.players.slice(0, 2) }).success, false);
  assert.equal(contract.teamSignupSchema.safeParse({ ...input, players: [...input.players, "BenchPlayer#XEN"] }).success, false);
  assert.match(contract.teamSignupSchema.safeParse({ ...input, substitute: "playerthree#333" }).error.issues[0].message, /different Riot ID/);
  const full = contract.teamSignupSchema.parse({ ...input, substitute: "BenchPlayer#XEN" });
  assert.deepEqual(contract.valorantRosterSummary(full), { entryType: "team", starterCount: 5, seeded: true, hasSubstitute: true });
  assert.deepEqual(contract.decodeValorantRoster(JSON.stringify(full.players)), { entryType: "team", players: full.players, substitute: null });
});

test("the December 11 signup window accepts only late requests and closes at 17:00 SAST", () => {
  const settings = { status: "announced", tournament: { signupClosesAt: "2026-12-10T21:55:00.000Z" } };
  const at = (time, open = true, event = settings) => contract.valorantSignupWindow(event, open, Date.parse(time));
  assert.deepEqual(at("2026-12-10T21:54:59Z"), { open: true, lateRequestOpen: false });
  assert.deepEqual(at("2026-12-10T21:55:00Z"), { open: false, lateRequestOpen: false });
  assert.deepEqual(at("2026-12-10T22:00:00Z", false), { open: false, lateRequestOpen: true });
  assert.deepEqual(at("2026-12-11T14:59:59Z"), { open: false, lateRequestOpen: true });
  assert.deepEqual(at("2026-12-11T15:00:00Z", true, { ...settings, tournament: null }), { open: false, lateRequestOpen: false });
  assert.deepEqual(at("2026-12-11T12:00:00Z", true, { ...settings, status: "closed" }), { open: false, lateRequestOpen: false });
});

test("a full late roster is stored as a request, never reserves players before review, and is seeded only once approved", async () => {
  const settings = { status: "announced" };
  const input = contract.teamSignupSchema.parse(entry());
  const captain = { id: "123456789012345678", guildId: "234567890123456789", username: "captain.test", member: true };
  const identity = { voterHash: "voter", networkHash: "network" };
  let saved;
  let reserved = 0;
  const reviews = [];
  const c = { async execute(sql, args) {
    if (sql.includes("signup_open, bracket_id")) return [[{ signup_open: 0, bracket_id: "test-bracket" }]];
    if (sql.includes("WHERE request_id")) return [saved && args[0] === saved.request_id ? [saved] : []];
    if (sql.includes("team_key = ? OR captain_id")) return [saved ? [saved] : []];
    if (sql.startsWith("INSERT INTO valorant_teams")) {
      const [, reference_code, request_id, submitter_hash, payload_hash, team_name, team_key, roster] = args;
      saved = { reference_code, request_id, submitter_hash, payload_hash, team_name, team_key, roster, captain_id: captain.id };
      return [[]];
    }
    if (sql.includes("SELECT t.team_name, t.roster")) return [[saved]];
    if (sql.startsWith("SELECT player_key")) return [[]];
    if (sql.startsWith("INSERT INTO valorant_team_players")) { reserved += args.length / 2; return [[]]; }
    if (sql.startsWith("UPDATE valorant_teams SET roster")) { saved.roster = args[0]; return [[]]; }
    assert.fail(sql);
  } };
  const teams = load("lib/valorant-teams.ts", {
    "@/lib/community-events": { communityEventTransaction: async (_id, work) => work(c, { settings }) },
    "@/lib/community-security": { communityHash: (value) => createHash("sha256").update(value).digest("hex") },
    "@/lib/valorant-team-storage": { ensureValorantTeamIntake: async () => {} },
    "@/lib/valorant-team-contract": { ...contract,
      valorantSignupWindow: (event, open) => contract.valorantSignupWindow(event, open, Date.parse("2026-12-11T14:00:00Z")) },
    "@/lib/brackets": {
      appendTournamentEntrant() { assert.fail("A late request cannot add a bracket entrant."); },
      async lockTournamentBracket(_, id, guild) { assert.equal(id, "test-bracket"); assert.equal(guild, captain.guildId); },
      async recordLateSignupReview(_, id, actor, review) { assert.equal(id, "test-bracket"); reviews.push(review); },
    },
  });
  const hash = teams.teamSignupHash(input);
  const receipt = await teams.registerValorantTeam(input, captain, null, hash, identity);
  assert.equal(receipt.requestStatus, "pending");
  assert.equal(receipt.seeded, false);
  assert.equal(reserved, 0);
  assert.deepEqual(await teams.registerValorantTeam(input, captain, null, hash, identity), receipt);
  const actor = { guildId: captain.guildId, actorId: captain.id, actorName: "Staff" };
  const approved = await teams.reviewValorantLateSignup(actor, receipt.reference, true);
  assert.equal(approved.requestStatus, "approved");
  assert.equal(approved.seeded, true);
  assert.equal(reserved, 5);
  assert.deepEqual(reviews, [{ reference: receipt.reference, approved: true, seedName: input.teamName }]);
  assert.deepEqual(await teams.reviewValorantLateSignup(actor, receipt.reference, true), approved);
  assert.equal(reserved, 5);
});

test("public signup requires Discord membership and gives an invite for a confirmed missing member", async () => {
  let member = false;
  let saves = 0;
  const route = load("app/api/events/valorant/signup/route.ts", {
    "@/lib/community-security": {
      assertCommunityOrigin() {},
      validateCommunityInteraction: () => ({ voterHash: "voter", networkHash: "network" }),
    },
    "@/lib/valorant-captain": {
      verifyValorantCaptain: async () => member
        ? { member, guildId: "123456789012345678", id: "234567890123456789", username: "captain.test" }
        : { member },
    },
    "@/lib/valorant-teams": {
      teamSignupHash: () => "hash", prepareTeamSignup: async () => null, sanitizeTeamLogo: async () => null,
      async registerValorantTeam(input, captain) {
        assert.equal(input.players[input.captainIndex].riotId, "PlayerThree#333");
        assert.equal(captain.username, "captain.test");
        saves++;
        return { reference: "XEN-VAL-000000000001" };
      },
    },
  });
  const input = { ...entry(), proof: "test" };
  const submit = () => route.POST(new Request("https://xenon.test/api/events/valorant/signup", { method: "POST", body: JSON.stringify(input) }));
  const missing = await submit();
  assert.equal(missing.status, 422);
  const refusal = await missing.json();
  assert.equal(refusal.code, "CAPTAIN_NOT_IN_DISCORD");
  assert.match(refusal.inviteUrl, /^https:\/\/(?:discord\.gg\/|discord\.com\/invite\/)/);
  assert.equal(saves, 0);
  member = true;
  const accepted = await submit();
  assert.equal(accepted.status, 201);
  assert.deepEqual(await accepted.json(), { success: true, reference: "XEN-VAL-000000000001" });
  assert.equal(saves, 1);
});

test("a managed tournament can pass 32 teams without relaxing standalone bracket constraints", () => {
  const brackets = load("lib/bracket-contract.ts");
  const draft = {
    name: "Demo tournament", format: "single", roundBestOf: 1, finalBestOf: 3,
    entrants: Array.from({ length: 65 }, (_, i) => `Team ${i + 1}`),
  };
  const state = brackets.bracketStateSchema.parse({ ...draft, acceptingTeams: true, scores: {} });
  const matches = brackets.resolveBracket(state).matches;
  assert.ok(matches.some((match) => [match.teamA?.name, match.teamB?.name].includes("Team 65")));
  assert.equal(brackets.bracketConfigSchema.safeParse(draft).success, false);
  assert.equal(brackets.bracketStateSchema.safeParse({ ...state, scores: { u1m1: { a: 1, b: 0 } } }).success, false);
});

test("a push-only deployment applies the bundled migration once and leaves an existing intake alone", async () => {
  for (const existing of [false, true]) {
    let checks = 0;
    let bracketChecks = 0;
    const writes = [];
    const { ensureValorantTeamIntake } = load("lib/valorant-team-storage.ts", {
      "@/lib/brackets": { ensureBracketTables: async () => { bracketChecks++; } },
      "@/lib/db": { getDbPool: () => ({
        async execute() {
          checks++;
          if (existing) return [[{ event_id: "valorant-december-2026" }]];
          throw Object.assign(new Error("Table missing"), { code: "ER_NO_SUCH_TABLE" });
        },
        async query(sql) { writes.push(sql.trim()); },
      }) },
    });
    await Promise.all([ensureValorantTeamIntake(), ensureValorantTeamIntake()]);
    assert.equal(checks, 1);
    if (existing) {
      assert.deepEqual(writes, []);
      assert.equal(bracketChecks, 0);
    } else {
      assert.equal(bracketChecks, 1);
      assert.equal(writes.length, 4);
      assert.ok(writes.slice(0, 3).every((query) => query.startsWith("CREATE TABLE IF NOT EXISTS")));
      assert.match(writes[3], /^INSERT IGNORE INTO valorant_team_intake/);
    }
  }
});
