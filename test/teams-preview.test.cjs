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

test("a shared coach uses a single public profile and links to both current rosters", async (t) => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const guildId = "100000000000000001", coachId = "100000000000000002", formerId = "100000000000000003";
  const previous = { DISCORD_BOT_URL: process.env.DISCORD_BOT_URL, WEBSITE_BOT_TOKEN: process.env.WEBSITE_BOT_TOKEN };
  process.env.DISCORD_BOT_URL = "https://bot.example";
  process.env.WEBSITE_BOT_TOKEN = "staff-preview-test";
  t.after(() => { for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  } });
  const member = { id: coachId, name: "Shared coach XE" };
  t.mock.method(global, "fetch", async () => Response.json({ guildId, rosters: {
    "main-roster": { coaches: [member.name], managers: [], coachMembers: [member] },
    "valorant-roster": { coaches: [member.name], managers: [], coachMembers: [member] },
  } }));
  const { getTeamRosters } = load("app/teams/rosters.ts", {
    "./_assets/laxiinho.png": { default: null },
    "@/lib/discord-roster": {},
    "@/lib/discord-management": { getManagementConfig: async () => ({ config: { pillars: [{
      key: "competitive",
      staffRoles: { coaches: ["100000000000000004"], managers: [] },
      coachProfiles: [
        { discordId: coachId, bio: "Helps both rosters prepare.", avatar: "YQ==", socials: [{ platform: "twitch", url: "https://www.twitch.tv/coach" }] },
        { discordId: formerId, bio: "Former coach details", avatar: null, socials: [] },
      ],
      teams: [
        { websiteRoster: "main-roster", status: "active", name: "Conspiracy", players: [{ name: "Player One", avatar: "YQ==", socials: [] }] },
        { websiteRoster: "valorant-roster", status: "active", name: "VALORANT Alpha", players: [] },
      ],
    }] } }) },
  });
  const rosters = await getTeamRosters(guildId);
  const coach = rosters[0].coaches[0];
  assert.equal(coach.id, rosters.at(-1).coaches[0].id);
  assert.equal(coach.name, member.name);
  assert.equal(coach.bio, "Helps both rosters prepare.");
  assert.ok(!JSON.stringify(rosters).includes(coachId));
  assert.ok(!JSON.stringify(rosters).includes("Former coach details"));
  const view = load("app/teams/teams-view.tsx", {
    "./teams.css": {},
    "next/image": { __esModule: true, default: ({ src, alt, className }) => React.createElement("img", { src, alt, className }) },
    "next/link": { __esModule: true, default: ({ children }) => React.createElement("span", null, children) },
    "@/components/layout/Navbar": { Navbar: () => null },
    "@/components/layout/Footer": { Footer: () => null },
    "@/components/layout/PageIntro": { PageIntro: () => null },
  });
  const html = renderToStaticMarkup(React.createElement(view.TeamsView, { rosters }));
  assert.equal(html.split(`id="coach-${coach.id}"`).length - 1, 1);
  assert.equal(html.split(`href="#coach-${coach.id}"`).length - 1, 2);
  assert.equal(html.split('class="team-profile-backdrop"').length - 1, 2);
  assert.match(html, /Teams coached by Shared coach XE/);
});
