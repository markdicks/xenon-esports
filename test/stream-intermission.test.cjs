const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");

test("broadcast logos require an exact entrant on an enabled bracket and use a private-data-free WebP response", async () => {
  const id = "0123456789abcdef01234567";
  let published = true, calls = 0;
  const route = load("app/api/brackets/[id]/team-logos/[seed]/route.ts", { "@/lib/db": { getDbPool: () => ({
    async execute(sql, args) {
      calls++;
      assert.match(sql, /b\.published = 1/);
      assert.match(sql, /JSON_EXTRACT\(t\.roster, '\$\.withdrawal'\) IS NULL/);
      assert.match(sql, /\$\.withdrawnSeeds/);
      assert.deepEqual(args, [id, "$.entrants[1]", "Alpha & Bravo", "Alpha & Bravo", "2"]);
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
