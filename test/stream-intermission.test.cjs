const test = require("node:test");
const assert = require("node:assert/strict");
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
    ["intro", "intermission", "result", "bar"], ["intro", "intermission", "result", "bar"],
  ]);
});

test("broadcast logos require an exact entrant on an enabled bracket and use a private-data-free WebP response", async () => {
  const id = "0123456789abcdef01234567";
  let published = true, calls = 0;
  const route = load("app/api/brackets/[id]/team-logos/[seed]/route.ts", { "@/lib/db": { getDbPool: () => ({
    async execute(sql, args) {
      calls++;
      assert.match(sql, /b\.published = 1/);
      assert.match(sql, /JSON_EXTRACT\(t\.roster, '\$\.withdrawal'\) IS NULL/);
      assert.match(sql, /\$\.withdrawnSeeds/);
      assert.match(sql, /intake.guild_id = b.guild_id AND intake.event_id = b.event_id/);
      assert.match(sql, /\$\.rehearsal/);
      assert.match(sql, /\$\.lateRequest\.status/);
      assert.deepEqual(args, [id, "$.entrants[1]", "Alpha & Bravo", "Alpha & Bravo", "2", "Alpha & Bravo"]);
      return [published ? [{ logo: Buffer.from("test-webp") }] : []];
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
  assert.equal(await response.text(), "test-webp");
  published = false;
  assert.equal((await get("2")).status, 404);
});
