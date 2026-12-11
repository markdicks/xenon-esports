const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");
const schedule = load("lib/valorant-pre-show-contract.ts");

function storage() {
  const entries = Array.from({ length: 7 }, (_, i) => ({
    reference_code: `XEN-EVT-PLAYER`.slice(0, -1) + i,
    selection_revision: `revision-${i}`, discord_username: `player${i}`, discord_id: null,
    status: i === 6 ? "pending" : "accepted", delivery_status: "pending", delivery_attempts: 0,
  }));
  const audit = [];
  const connection = { async execute(sql, args = []) {
    const active = entries.filter((row) => row.status === "accepted");
    if (sql.startsWith("SELECT 1") || sql.startsWith("INSERT IGNORE")) return [[]];
    if (sql.startsWith("SELECT p.reference_code") && sql.includes("r.discord_username")) {
      return [active.filter((row) => row.delivery_status === "pending" && !row.lease_token).slice(0, 5)];
    }
    if (sql.startsWith("SELECT p.discord_id")) {
      return [active.filter((row) => row.reference_code === args[1] && row.selection_revision === args[2] && row.lease_token === args[3])];
    }
    if (sql.startsWith("SELECT p.reference_code") && sql.includes("p.reference_code <> ?")) {
      return [active.filter((row) => row.discord_id === args[1] && row.reference_code !== args[2])];
    }
    if (sql.startsWith("SELECT p.reference_code")) return [active];
    if (sql.includes("SET lease_token = ?")) {
      const row = active.find((row) => row.reference_code === args[1]);
      row.lease_token = args[0]; row.delivery_attempts++;
      return [{}];
    }
    if (sql.includes("SET discord_id = ?")) {
      active.find((row) => row.reference_code === args[1]).discord_id = args[0];
      return [{}];
    }
    if (sql.includes("SET delivery_status = ?")) {
      const row = active.find((row) => row.reference_code === args[1]);
      row.delivery_status = args[0]; row.lease_token = null;
      return [{}];
    }
    if (sql.includes("SET check_in_position = ?")) {
      const row = active.find((row) => row.reference_code === args[2]);
      row.check_in_position = args[0]; row.checked_in_ms = args[1];
      return [{}];
    }
    if (sql.includes("INSERT INTO community_event_history")) { audit.push(args); return [{}]; }
    assert.fail(sql);
  } };
  const service = load("lib/valorant-pre-show.ts", {
    "@/lib/db": { getDbPool: () => connection },
    "@/lib/community-events": { communityEventTransaction: (_id, action) => action(connection, { settings: { status: "announced" } }) },
  });
  return { entries, audit, service };
}

test("only accepted pre-show entries receive leased DMs, with stable Discord linking and separate receipts", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-11T15:00:00Z"));
  const { entries, service } = storage();
  const first = await service.claimPreShowDeliveries();
  assert.equal(first.jobs.length, 5);
  assert.equal(first.opensAt, schedule.preShowCheckInOpensAt);
  assert.equal((await service.claimPreShowDeliveries()).jobs.length, 1);
  assert.equal(entries[6].delivery_attempts, 0);
  const discordId = "123456789012345678";
  assert.deepEqual(await service.bindPreShowRecipient(first.jobs[0], discordId), { status: "linked" });
  assert.deepEqual(await service.bindPreShowRecipient(first.jobs[1], discordId), { status: "duplicate-account" });
  await service.finishPreShowDelivery(first.jobs[0], "dms-closed");
  assert.equal(entries[0].discord_id, discordId);
  assert.equal(entries[0].delivery_status, "dms-closed");
  entries[2].status = "withdrawn";
  await assert.rejects(service.bindPreShowRecipient(first.jobs[2], "223456789012345678"), /selection or delivery changed/);
});

test("players check in between 13:00 and 13:30 SAST, receive paired slots, and can look up the same time later", async (t) => {
  let now = Date.parse("2026-12-12T10:59:59Z");
  t.mock.method(Date, "now", () => now);
  const { entries, audit, service } = storage();
  entries.forEach((row, index) => { row.discord_id = "123456789012345678".slice(0, -1) + index; });
  const checkIn = (index) => service.checkInPreShowPlayer(entries[index].discord_id);
  assert.equal((await checkIn(0)).status, "upcoming");
  assert.equal(audit.length, 0);
  now = Date.parse("2026-12-12T11:00:00Z");
  const expected = ["12:15", "12:15", "12:25", "12:25", "12:35"];
  for (const [index, time] of expected.entries()) {
    const result = await checkIn(index);
    assert.equal(result.game, Math.ceil((index + 1) / 2));
    assert.equal(result.startsAt, `2026-12-12T${time}:00.000Z`);
  }
  await assert.rejects(checkIn(6), /accepted 1v1 entry/);
  now = Date.parse("2026-12-12T11:30:00Z");
  await assert.rejects(checkIn(5), /has closed/);
  assert.equal((await checkIn(0)).game, 1);
  assert.equal((await service.claimPreShowDeliveries()).jobs.length, 0);
  assert.equal(audit.length, expected.length);
});
