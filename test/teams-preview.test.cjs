const assert = require("node:assert/strict");
const test = require("node:test");
const load = require("./load-typescript.cjs");

test("Teams preview requires bot authentication and returns only the selected guild's display data", async (t) => {
  const guildId = "100000000000000001";
  const previous = process.env.DISCORD_GUILD_ID;
  process.env.DISCORD_GUILD_ID = guildId;
  t.after(() => { if (previous === undefined) delete process.env.DISCORD_GUILD_ID; else process.env.DISCORD_GUILD_ID = previous; });
  const rosters = [
    { id: "main-roster", name: "Conspiracy", players: [{ name: "Laxiinho", role: "Captain" }] },
    { id: "valorant-roster", name: "Xenon VALORANT", players: [{ name: "Valorant Captain", role: "Captain" }] },
  ];
  const reads = [];
  const route = load("app/api/bot/teams-preview/route.ts", {
    "@/app/teams/rosters": { getTeamRosters: async (id) => { reads.push(id); return rosters; } },
    "@/lib/meeting-api": {
      authorizeBot: (request) => request.headers.get("Authorization") === "Bearer preview-test",
      meetingJson: (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } }),
      readMeetingJson: (request) => request.json(),
    },
  });
  const post = (data, allowed = true) => route.POST(new Request("https://xenon.example/api/bot/teams-preview", {
    method: "POST", headers: allowed ? { Authorization: "Bearer preview-test" } : {}, body: JSON.stringify(data),
  }));
  assert.equal((await post({ guildId }, false)).status, 401);
  assert.equal((await post({ guildId: "100000000000000002" })).status, 403);
  assert.equal((await post({ guildId, override: true })).status, 400);
  assert.equal(reads.length, 0);
  const response = await post({ guildId });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { rosters });
  assert.deepEqual(reads, [guildId]);
});

test("Teams preview keeps the saved player order and includes only an active linked VALORANT team", async () => {
  const guildId = "100000000000000001";
  const team = { websiteRoster: "valorant-roster", status: "active", name: "Xenon VALORANT", players: [
    { name: "Second signup", role: "Captain", socials: [] },
    { name: "Awaiting role", pending: "adding", socials: [] },
    { name: "First signup", role: null, socials: [] },
  ] };
  const { getTeamRosters } = load("app/teams/rosters.ts", {
    "./_assets/laxiinho.png": { default: null },
    "@/lib/discord-roster": {},
    "@/lib/discord-management": { getManagementConfig: async () => ({ config: { pillars: [{ key: "competitive", teams: [team] }] } }) },
  });
  const rosters = await getTeamRosters(guildId);
  assert.deepEqual(rosters.map(({ id }) => id), ["main-roster", "second-roster", "valorant-roster"]);
  assert.deepEqual(rosters.at(-1).players.map(({ name }) => name), ["Second signup", "First signup"]);
  team.status = "deleting";
  assert.deepEqual((await getTeamRosters(guildId)).map(({ id }) => id), ["main-roster", "second-roster"]);
});

test("linked team staff display Discord nicknames and keep player data when the directory is unavailable", async (t) => {
  const guildId = "100000000000000001";
  const previous = { DISCORD_BOT_URL: process.env.DISCORD_BOT_URL, WEBSITE_BOT_TOKEN: process.env.WEBSITE_BOT_TOKEN };
  process.env.DISCORD_BOT_URL = "https://bot.example";
  process.env.WEBSITE_BOT_TOKEN = "staff-preview-test";
  t.after(() => { for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  } });
  let available = true;
  const fetch = t.mock.method(global, "fetch", async (url, options) => {
    assert.equal(String(url), "https://bot.example/api/website/team-staff");
    assert.equal(options.headers.Authorization, "Bearer staff-preview-test");
    return available ? Response.json({ guildId, rosters: { "main-roster": { coaches: ["Coach XE"], managers: ["Dedicated", "Shared Manager"] } } })
      : new Response(null, { status: 503 });
  });
  const { getTeamRosters } = load("app/teams/rosters.ts", {
    "./_assets/laxiinho.png": { default: null },
    "@/lib/discord-roster": {},
    "@/lib/discord-management": { getManagementConfig: async () => ({ config: { pillars: [{
      key: "competitive", staffRoles: { coaches: ["100000000000000002"], managers: ["100000000000000003"] },
      teams: [{ websiteRoster: "main-roster", status: "active", name: "Conspiracy", players: [{ name: "Laxiinho", socials: [] }],
        staffRoles: { coaches: [], managers: ["100000000000000004"] } }],
    }] } }) },
  });
  let [roster] = await getTeamRosters(guildId);
  assert.deepEqual(roster.staff, [{ role: "Coach", name: "Coach XE" }, { role: "Team manager", name: "Dedicated, Shared Manager" }]);
  assert.equal(fetch.mock.calls.length, 1);
  available = false;
  [roster] = await getTeamRosters(guildId);
  assert.equal(roster.staff[0].name, "Discord names temporarily unavailable");
  assert.equal(roster.players[0].name, "Laxiinho");
});
