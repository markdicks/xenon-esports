const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const load = require("./load-typescript.cjs");

test("the OBS library exposes distinct, tournament-scoped sources for both streams", () => {
  const { obsSceneGroups, obsScenes, obsSceneHref } = load("lib/obs-scenes.ts");
  const id = "0123456789abcdef01234567";
  const library = obsSceneGroups.flatMap((group) => group.scenes);
  const routes = new Set(obsScenes.map((scene) => scene.slug));
  const urls = new Set(library.map((scene) => obsSceneHref(scene, id)));
  assert.equal(urls.size, library.length);
  assert.ok(routes.has("intermission"));
  assert.ok(urls.has(`/obs/brackets/${id}`));
  assert.ok(urls.has(`/obs/brackets/${id}?view=overview`));
  for (const scene of library.filter((scene) => !scene.kind.startsWith("bracket"))) {
    assert.ok(routes.has(scene.slug));
    assert.ok(urls.has(`/obs/${scene.slug}?tournament=${id}`));
  }
  assert.deepEqual(obsSceneGroups.slice(1).map((group) => group.scenes.map((scene) => scene.kind)), [
    ["intro", "veto", "intermission", "animated-intermission", "stream-lineup", "result", "bar"],
    ["intro", "veto", "intermission", "animated-intermission", "stream-lineup", "result", "bar"],
  ]);
  for (const stream of ["1", "2"]) {
    assert.ok(urls.has(`/obs/intermission-${stream}?tournament=${id}`));
    assert.ok(urls.has(`/obs/animated-intermission-${stream}?tournament=${id}`));
    assert.ok(urls.has(`/obs/stream-lineup-${stream}?tournament=${id}`));
  }
});

test("ongoing and next keeps the main match on its own stream and shows the other stream separately", async (t) => {
  const id = "0123456789abcdef01234567";
  const instant = Date.parse("2026-12-12T15:00:00Z");
  t.mock.method(Date, "now", () => instant);
  const state = { name: "Test finals", format: "single", entrants: ["Alpha", "Bravo", "Charlie", "Delta"],
    roundBestOf: 3, finalBestOf: 3, scores: { u1m1: { a: 1, b: 0 } } };
  const settings = { rehearsal: true, matches: {}, intermissionMatches: { "1": "u1m1", "2": "u1m2" }, matchStarts: {} };
  let published = true;
  const route = load("app/api/brackets/[id]/countdowns/route.ts", {
    "@/lib/community-events": { publicCommunityEvent: async () => ({ settings: {} }) },
    "@/lib/db": { getDbPool: () => ({ async execute(sql) {
      assert.match(sql, /b\.published = 1/);
      return [published ? [{ state, settings }] : []];
    } }) },
  });
  const request = (stream) => route.GET(new Request(`https://xenon.test/api/brackets/${id}/countdowns?view=stream-lineup&stream=${stream}`),
    { params: Promise.resolve({ id }) });
  const read = async (stream) => {
    const response = await request(stream);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    return response.json();
  };
  const first = await read(1);
  const second = await read(2);
  assert.equal(first.serverTime, instant);
  assert.deepEqual(first.details.matchup.teams.map((team) => team.name), ["Alpha", "Delta"]);
  assert.deepEqual(first.details.matchup.score, { a: 1, b: 0 });
  assert.equal(first.details.matchup.status, "between-maps");
  assert.deepEqual(second.details.matchup.teams.map((team) => team.name), ["Bravo", "Charlie"]);
  assert.deepEqual(second.details.matchup.score, { a: 0, b: 0 });
  assert.equal(second.details.matchup.status, "next");
  assert.deepEqual(first.details.lineup.other, second.details.matchup);
  assert.deepEqual(second.details.lineup.other, first.details.matchup);
  assert.equal(first.intermission.matchId, "u2m1");
  assert.deepEqual(first.intermission, second.intermission);
  assert.equal(first.details.lineup.next.bestOf, 3);
  assert.ok(first.details.lineup.next.teams.every((team) => /Winner/i.test(team)));
  assert.equal(first.details.lineup.next.estimated, true);
  assert.ok(Date.parse(first.intermission.startsAt) > instant);

  settings.matchStarts.u2m1 = "2026-12-12T21:30:00Z";
  const adjusted = await read(2);
  assert.equal(Date.parse(adjusted.intermission.startsAt), Date.parse(settings.matchStarts.u2m1));
  assert.equal(adjusted.details.lineup.next.estimated, false);
  state.scores.u1m1 = { a: 2, b: 0 };
  assert.equal((await read(2)).details.lineup.other, null);
  assert.equal((await read(1)).details.lineup.other.teams[0].name, "Bravo");
  state.scores.u1m2 = { a: 0, b: 2 };
  const seeded = await read(1);
  assert.equal(seeded.details.matchup, null);
  assert.deepEqual(seeded.details.lineup.next.teams, ["Alpha", "Charlie"]);
  assert.equal((await request(3)).status, 404);
  published = false;
  assert.equal((await request(1)).status, 404);
});

test("broadcast logos require an exact entrant on an enabled bracket and use a private-data-free WebP response", async () => {
  const id = "0123456789abcdef01234567";
  const captain = "111111111111111111";
  const png = await sharp({ create: { width: 12, height: 16, channels: 4, background: "#79ff5280" } }).png().toBuffer();
  let published = true, calls = 0;
  const route = load("app/api/brackets/[id]/team-logos/[seed]/route.ts", { sharp: { default: sharp }, "@/lib/db": { getDbPool: () => ({
    async execute(sql, args) {
      calls++;
      assert.match(sql, /b\.published = 1/);
      assert.match(sql, /JSON_EXTRACT\(t\.roster, '\$\.withdrawal'\) IS NULL/);
      assert.match(sql, /\$\.withdrawnSeeds/);
      assert.match(sql, /source.guild_id = b.guild_id AND source.event_id = b.event_id/);
      assert.match(sql, /\$\.rehearsal/);
      assert.match(sql, /\$\.lateRequest\.status/);
      if (sql.startsWith("SELECT t.id")) {
        assert.deepEqual(args, ["Alpha & Bravo", id, "$.entrants[1]", "Alpha & Bravo", "2"]);
        return [published ? [{ id: 3, bracket_id: id, team_name: "Alpha & Bravo", captain_id: captain, has_logo: 1,
          intake_bracket_id: id, assigned_captain: null, bracket_captains: null }] : []];
      }
      assert.deepEqual(args, [id, "$.entrants[1]", "Alpha & Bravo", "2", 3, "Alpha & Bravo", captain, "Alpha & Bravo", null]);
      return [published ? [{ logo: png }] : []];
    },
  }) } });
  const get = (seed, team = "Alpha & Bravo") => route.GET(new Request(`https://xenon.test/api/brackets/${id}/team-logos/${seed}?${new URLSearchParams({ team })}`),
    { params: Promise.resolve({ id, seed }) });
  assert.equal((await get("0")).status, 404);
  assert.equal((await get("2", "")).status, 404);
  assert.equal(calls, 0);
  const response = await get("2");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/webp");
  assert.match(response.headers.get("cache-control"), /no-store/);
  const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.hasAlpha, true);
  published = false;
  assert.equal((await get("2")).status, 404);
});

test("OBS reuses approved logos across signup brackets and handles aliases without selecting ambiguous teams", async () => {
  const target = "0123456789abcdef01234567", intake = "a".repeat(24), old = "b".repeat(24);
  const captain = "111111111111111111", other = "222222222222222222";
  const jpeg = await sharp({ create: { width: 32, height: 24, channels: 3, background: "#de6528" } }).jpeg().toBuffer();
  const signups = [];
  const logoReads = [];
  let assigned = null, bracketCaptains = null;
  const logoService = load("lib/obs-team-logo.ts", { sharp: { default: sharp }, "@/lib/db": { getDbPool: () => ({
    async execute(sql, args) {
      if (sql.startsWith("SELECT t.id")) return [signups.map((row) => ({ ...row, intake_bracket_id: intake, assigned_captain: assigned, bracket_captains: bracketCaptains }))];
      logoReads.push(args[4]);
      return [[{ logo: args[4] === 1 ? Buffer.from("unreadable") : jpeg }]];
    },
  }) } });
  const row = (id, bracket_id, team_name, captain_id = captain) => ({ id, bracket_id, team_name, captain_id, has_logo: 1 });
  signups.push(row(1, intake, "Ａlpha"), row(2, old, "Alpha"));
  const restored = await logoService.publicObsTeamLogo(target, "1", "Alpha");
  assert.equal((await sharp(restored).metadata()).format, "webp");
  assert.deepEqual(logoReads.splice(0), [1, 2]);

  signups.splice(0, signups.length, row(2, old, "Night-Owls"));
  assert.ok(await logoService.publicObsTeamLogo(target, "2", "Night Owls"));
  assert.deepEqual(logoReads.splice(0), [2]);
  signups.push(row(3, intake, "NightOwls", other));
  assert.equal(await logoService.publicObsTeamLogo(target, "2", "Night Owls"), null);
  assert.deepEqual(logoReads, []);

  assigned = other;
  bracketCaptains = JSON.stringify({ "Crew 2": other });
  assert.ok(await logoService.publicObsTeamLogo(target, "2", "Crew 2"));
  assert.deepEqual(logoReads.splice(0), [3]);
  bracketCaptains = { "Crew 2": other, "Crew 3": other };
  assert.equal(await logoService.publicObsTeamLogo(target, "2", "Crew 2"), null);
  assert.deepEqual(logoReads, []);
});
