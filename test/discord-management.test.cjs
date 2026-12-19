const test = require("node:test");
const assert = require("node:assert/strict");
const loadTypeScript = require("./load-typescript.cjs");
const config = { pillars: ["content", "operations", "competitive", "creators", "community", "staff"].map((key) => ({
  key, leadRoleId: null, targets: [], permissions: [], subroles: [], pendingChannels: [], leadAccess: [], leadAccessPending: false,
})) };

test("welcome settings extend existing configuration and keep short, unique message templates", async () => {
  const welcome = { enabled: true, channelId: "932710388632526858",
    templates: { general: [], updates: ["Hi {member}! Watch for Xenon news."], events: [], giveaways: [], mixed: [] } };
  const saved = { ...config, welcome };
  const pool = { execute: async () => [[{ revision: "stored-revision", configuration: JSON.stringify(saved) }]] };
  const management = loadTypeScript("lib/discord-management.ts", { "@/lib/db": { getDbPool: () => pool } });
  assert.deepEqual((await management.getManagementConfig("444444444444444444")).config, saved);
  for (const line of ["Missing mention", "{member} and {member}", "Hello {member}\nSpam", "{member}", `Hi {member}! ${"x".repeat(140)}`]) {
    const bad = { ...welcome, templates: { ...welcome.templates, updates: [line] } };
    assert.equal(management.managementSchema.safeParse({ ...config, welcome: bad }).success, false);
  }
  assert.equal(management.managementSchema.safeParse({ ...saved, welcome: { ...welcome, templates: { ...welcome.templates, events: ["Hi {member}", " Hi {member} "] } } }).success, false);
});

test("management API requires the internal bot secret and validates scope documents", async (t) => {
  const previous = process.env.WEBSITE_BOT_TOKEN;
  t.after(() => { if (previous === undefined) delete process.env.WEBSITE_BOT_TOKEN; else process.env.WEBSITE_BOT_TOKEN = previous; });
  process.env.WEBSITE_BOT_TOKEN = "management-test";
  const management = loadTypeScript("lib/discord-management.ts", { "@/lib/db": { getDbPool: () => { throw new Error("Unexpected DB access"); } } });
  let writes = 0;
  const api = loadTypeScript("app/api/bot/management/route.ts", {
    "@/lib/discord-management": { ...management, getManagementConfig: async () => ({ revision: null, config: null }),
      saveManagementConfig: async () => { writes++; return writes === 1 ? "0899fdb8-5e85-45fb-b399-5d77523f8300" : null; } },
  });
  assert.equal((await api.GET(new Request("https://xenon.example/api/bot/management?guildId=111111111111111111"))).status, 401);
  const request = (body) => new Request("https://xenon.example/api/bot/management", {
    method: "PUT", headers: { Authorization: "Bearer management-test" }, body: JSON.stringify(body),
  });
  const body = { guildId: "111111111111111111", actorId: "222222222222222222", revision: null, config };
  assert.equal((await api.PUT(request(body))).status, 200);
  assert.equal((await api.PUT(request(body))).status, 409);
  const unsafe = structuredClone(body); unsafe.config.pillars[0].permissions = ["Administrator"];
  assert.equal((await api.PUT(request(unsafe))).status, 400);
  const duplicate = structuredClone(body); duplicate.config.pillars[1].key = "content";
  assert.equal((await api.PUT(request(duplicate))).status, 400);
  const missingStaff = structuredClone(body); missingStaff.config.pillars.pop();
  assert.equal((await api.PUT(request(missingStaff))).status, 400);
  const overLimit = structuredClone(body); overLimit.config.pillars[0].subroles = Array.from({ length: 6 }, () => ({ id: "333333333333333333", name: "Test", permissions: [] }));
  assert.equal((await api.PUT(request(overLimit))).status, 400);
  assert.equal(writes, 2);
});

test("legacy five-pillar settings load with Staff unassigned without changing existing access", async () => {
  const legacy = structuredClone(config); legacy.pillars.pop();
  Object.assign(legacy.pillars[0], { leadRoleId: "111111111111111111", targets: [{ id: "222222222222222222", type: "category" }],
    permissions: ["ViewChannel"], subroles: [{ id: "333333333333333333", name: "Editors", permissions: ["ViewChannel"] }] });
  const pool = { execute: async () => [[{ revision: "stored-revision", configuration: JSON.stringify(legacy) }]] };
  const management = loadTypeScript("lib/discord-management.ts", { "@/lib/db": { getDbPool: () => pool } });
  const result = await management.getManagementConfig("444444444444444444");
  assert.equal(result.revision, "stored-revision");
  assert.deepEqual(result.config.pillars.slice(0, 5), legacy.pillars);
  assert.deepEqual(result.config.pillars[5], config.pillars[5]);
});

test("saved Staff permissions survive reads and malformed legacy configurations fail closed", async () => {
  const saved = structuredClone(config);
  Object.assign(saved.pillars[5], { leadRoleId: "111111111111111111", targets: [{ id: "222222222222222222", type: "channel" }], permissions: ["ViewChannel"] });
  const pool = { execute: async () => [[{ revision: "stored-revision", configuration: saved }]] };
  const management = loadTypeScript("lib/discord-management.ts", { "@/lib/db": { getDbPool: () => pool } });
  assert.deepEqual((await management.getManagementConfig("444444444444444444")).config, saved);
  saved.pillars.pop(); saved.pillars[1].key = "content";
  await assert.rejects(management.getManagementConfig("444444444444444444"));
});

test("management storage uses parameterized SQL and revision-based compare-and-swap", async () => {
  const queries = [];
  const pool = { execute: async (sql, params) => { queries.push([sql, params]); return [{ affectedRows: queries.length === 1 ? 1 : 0 }]; } };
  const management = loadTypeScript("lib/discord-management.ts", { "@/lib/db": { getDbPool: () => pool } });
  const saved = await management.saveManagementConfig("111111111111111111", null, config, "222222222222222222");
  assert.match(saved, /^[a-f0-9-]{36}$/);
  assert.match(queries[0][0], /INSERT IGNORE.*VALUES \(\?, \?, \?, \?\)/);
  assert.equal(queries[0][1][2], JSON.stringify(config));
  assert.equal(await management.saveManagementConfig("111111111111111111", saved, config, "222222222222222222"), null);
  assert.match(queries[1][0], /WHERE guild_id = \? AND revision = \?/);
  assert.equal(queries[1][1][4], saved);
});

test("competitive team storage supports separate quotas and rejects teams outside Competitive", () => {
  const { managementSchema } = loadTypeScript("lib/discord-management.ts", { "@/lib/db": { getDbPool: () => { throw new Error("Unexpected DB access"); } } });
  const saved = structuredClone(config), team = { id: "0899fdb8-5e85-45fb-b399-5d77523f8300", name: "Alpha", categoryId: "111111111111111111", status: "active",
    roles: [{ id: "222222222222222222", name: "Alpha", permissions: ["ViewChannel"] }], pendingChannels: [] };
  saved.pillars[2].teams = [team]; assert.equal(managementSchema.safeParse(saved).success, true);
  const teams = Array.from({ length: 11 }, (_, index) => {
    const suffix = String(index).padStart(12, "0");
    return { ...team, id: `0899fdb8-5e85-45fb-b399-${suffix}`, categoryId: `100000${suffix}`,
      roles: [{ ...team.roles[0], id: `200000${suffix}` }], websiteRoster: index === 0 ? "valorant-roster" : null };
  });
  saved.pillars[2].teams = teams.slice(0, 10); assert.equal(managementSchema.safeParse(saved).success, true);
  saved.pillars[2].teams = teams; assert.equal(managementSchema.safeParse(saved).success, false);
  saved.pillars[2].teams = [team]; team.roles = Array.from({ length: 4 }, () => team.roles[0]); assert.equal(managementSchema.safeParse(saved).success, false);
  team.roles = [{ id: "222222222222222222", name: "Alpha", permissions: ["ViewChannel"] }];
  saved.pillars[0].teams = saved.pillars[2].teams; delete saved.pillars[2].teams; assert.equal(managementSchema.safeParse(saved).success, false);
});

test("shared and team-specific staff roles use distinct Discord IDs within each position", () => {
  const { managementSchema } = loadTypeScript("lib/discord-management.ts");
  const saved = structuredClone(config);
  const coach = "100000000000000001", manager = "100000000000000002";
  saved.pillars[2].staffRoles = { coaches: [coach], managers: [manager] };
  saved.pillars[2].teams = [{
    id: "0899fdb8-5e85-45fb-b399-5d77523f8300", name: "Conspiracy", categoryId: null, status: "creating",
    roles: [{ id: "222222222222222222", name: "Conspiracy", permissions: ["ViewChannel"] }],
    pendingChannels: [], staffRoles: { coaches: [coach], managers: [] },
  }];
  assert.equal(managementSchema.safeParse(saved).success, true);
  saved.pillars[2].staffRoles.managers.push(manager);
  assert.equal(managementSchema.safeParse(saved).success, false);
  saved.pillars[2].staffRoles.managers.pop();
  saved.pillars[0].staffRoles = { coaches: [], managers: [] };
  assert.equal(managementSchema.safeParse(saved).success, false);
});

test("player cards require unique Discord IDs, matching social platforms and a fixed square WebP", async () => {
  const sharp = require("sharp");
  const { managementSchema } = loadTypeScript("lib/discord-management.ts");
  const { validTeamRosterImages } = loadTypeScript("lib/team-roster-images.ts");
  const photo = (width, height) => sharp({ create: { width, height, channels: 3, background: "#4fffd8" } }).webp().toBuffer();
  const team = { id: "0899fdb8-5e85-45fb-b399-5d77523f8300", name: "Conspiracy", categoryId: "111111111111111111",
    status: "active", roles: [{ id: "222222222222222222", name: "Conspiracy", permissions: ["ViewChannel"] }], pendingChannels: [], websiteRoster: "main-roster",
    players: [{ discordId: "333333333333333333", name: "Laxiinho", role: "Captain", avatar: (await photo(256, 256)).toString("base64"),
      socials: [{ platform: "youtube", url: "https://www.youtube.com/@laxiinho" }] }] };
  const saved = structuredClone(config);
  saved.pillars[2].teams = [team];
  assert.equal(managementSchema.safeParse(saved).success, true);
  assert.equal(await validTeamRosterImages(saved), true);
  team.players[0].avatar = (await photo(256, 128)).toString("base64");
  assert.equal(await validTeamRosterImages(saved), false);
  team.players[0].socials[0].platform = "twitch";
  assert.equal(managementSchema.safeParse(saved).success, false);
  team.players[0].socials = [];
  team.players.push(team.players[0]);
  assert.equal(managementSchema.safeParse(saved).success, false);
});

test("coach profiles use unique Discord IDs and the same square WebP validation as players", async () => {
  const sharp = require("sharp");
  const { managementSchema } = loadTypeScript("lib/discord-management.ts");
  const { validTeamRosterImages } = loadTypeScript("lib/team-roster-images.ts");
  const saved = structuredClone(config);
  const photo = (width, height) => sharp({ create: { width, height, channels: 3, background: "#4fffd8" } }).webp().toBuffer();
  const profile = { discordId: "100000000000000001", bio: "Coach introduction", avatar: (await photo(256, 256)).toString("base64"), socials: [] };
  saved.pillars[2].coachProfiles = [profile];
  assert.equal(managementSchema.safeParse(saved).success, true);
  assert.equal(await validTeamRosterImages(saved), true);
  profile.avatar = (await photo(256, 128)).toString("base64");
  assert.equal(await validTeamRosterImages(saved), false);
  profile.avatar = null;
  saved.pillars[2].coachProfiles.push(profile);
  assert.equal(managementSchema.safeParse(saved).success, false);
  saved.pillars[2].coachProfiles.pop();
  saved.pillars[0].coachProfiles = [profile];
  assert.equal(managementSchema.safeParse(saved).success, false);
});

test("lead permission ownership defaults safely for old records and validates supported baseline flags", async () => {
  const management = loadTypeScript("lib/discord-management.ts", { "@/lib/db": { getDbPool: () => { throw new Error("Unexpected DB access"); } } });
  const legacy = structuredClone(config);
  legacy.pillars.forEach((pillar) => { delete pillar.leadAccess; delete pillar.leadAccessPending; });
  const parsed = management.managementSchema.parse(legacy);
  assert.ok(parsed.pillars.every((pillar) => pillar.leadAccess.length === 0 && pillar.leadAccessPending === false));
  const entry = { channelId: "111111111111111111", roleId: "222222222222222222", managed: ["ViewChannel"], allow: [], deny: ["ViewChannel"] };
  parsed.pillars[0].leadAccess = [entry]; parsed.pillars[0].leadAccessPending = true;
  assert.equal(management.managementSchema.safeParse(parsed).success, true);
  entry.managed = ["Administrator"];
  assert.equal(management.managementSchema.safeParse(parsed).success, false);
  entry.managed = ["ViewChannel"]; entry.allow = ["SendMessages"];
  assert.equal(management.managementSchema.safeParse(parsed).success, false);
  entry.allow = []; parsed.pillars[0].leadAccess.push(structuredClone(entry));
  assert.equal(management.managementSchema.safeParse(parsed).success, false);
});

test("management API bounds streamed permission ownership data even without Content-Length", async (t) => {
  const previous = process.env.WEBSITE_BOT_TOKEN;
  t.after(() => { if (previous === undefined) delete process.env.WEBSITE_BOT_TOKEN; else process.env.WEBSITE_BOT_TOKEN = previous; });
  process.env.WEBSITE_BOT_TOKEN = "management-test";
  let writes = 0;
  const management = loadTypeScript("lib/discord-management.ts", { "@/lib/db": { getDbPool: () => { throw new Error("Unexpected DB access"); } } });
  const api = loadTypeScript("app/api/bot/management/route.ts", { "@/lib/discord-management": { ...management, saveManagementConfig: async () => { writes++; } } });
  const request = new Request("https://xenon.example/api/bot/management", { method: "PUT", duplex: "half",
    headers: { Authorization: "Bearer management-test" },
    body: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(4_000_001)); controller.close(); } }),
  });
  assert.equal((await api.PUT(request)).status, 413); assert.equal(writes, 0);
});

test("shared categories retain independent per-area presets and reject unsafe target flags", () => {
  const management = loadTypeScript("lib/discord-management.ts", { "@/lib/db": { getDbPool: () => {} } });
  const saved = structuredClone(config);
  for (const [index, roleId] of [[0, "111111111111111111"], [1, "222222222222222222"]]) {
    saved.pillars[index].leadRoleId = roleId;
    saved.pillars[index].targets = [{ id: "333333333333333333", type: "category", modPermissions: index === 0, permissions: ["ViewChannel"] }];
  }
  assert.equal(management.managementSchema.safeParse(saved).success, true);
  saved.pillars[1].targets[0].permissions = ["Administrator"];
  assert.equal(management.managementSchema.safeParse(saved).success, false);
  saved.pillars[1].targets[0].permissions = ["ViewChannel"];
  saved.pillars[0].targets.push(saved.pillars[0].targets[0]);
  assert.equal(management.managementSchema.safeParse(saved).success, false);
});
