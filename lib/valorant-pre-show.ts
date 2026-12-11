import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PoolConnection, RowDataPacket, ResultSetHeader } from "mysql2/promise";
import { valorantEventId } from "@/lib/community-contract";
import { communityEventTransaction } from "@/lib/community-events";
import { communityError } from "@/lib/community-security";
import { getDbPool } from "@/lib/db";
import { preShowCheckInClosesAt, preShowCheckInOpensAt, preShowGame, preShowPlayerLimit, type PreShowDeliveryOutcome } from "@/lib/valorant-pre-show-contract";

const opensAt = Date.parse(preShowCheckInOpensAt);
const closesAt = Date.parse(preShowCheckInClosesAt);
const maxAttempts = 8;
const selected = `FROM valorant_pre_show_players p JOIN community_registrations r
  ON r.reference_code = p.reference_code AND r.revision = p.selection_revision
  WHERE r.event_id = ? AND r.status = 'accepted'`;
type DeliveryLease = { reference: string; revision: string; leaseToken: string };

let table: Promise<void> | undefined;
function ensurePreShowTable() {
  table ??= (async () => {
    const db = getDbPool();
    try { await db.execute("SELECT 1 FROM valorant_pre_show_players LIMIT 0"); }
    catch (error) {
      if ((error as { code?: string }).code !== "ER_NO_SUCH_TABLE") throw error;
      await db.query(await readFile(join(process.cwd(), "sql", "017_valorant_pre_show_checkin.sql"), "utf8"));
    }
  })().catch((error) => { table = undefined; throw error; });
  return table;
}

export async function claimPreShowDeliveries() {
  const schedule = { opensAt: preShowCheckInOpensAt, closesAt: preShowCheckInClosesAt };
  if (Date.now() >= closesAt) return { ...schedule, jobs: [] };
  await ensurePreShowTable();
  return communityEventTransaction(valorantEventId, async (c, event) => {
    if (["closed", "complete"].includes(event.settings.status) || Date.now() >= closesAt) return { ...schedule, jobs: [] };
    await c.execute(`INSERT IGNORE INTO valorant_pre_show_players (reference_code, selection_revision)
      SELECT reference_code, revision FROM community_registrations WHERE event_id = ? AND status = 'accepted'`, [valorantEventId]);
    const [rows] = await c.execute<RowDataPacket[]>(`SELECT p.reference_code, p.selection_revision, p.discord_id, r.discord_username
      ${selected} AND p.delivery_status IN ('pending','retrying') AND p.delivery_attempts < ? AND p.next_attempt_at <= NOW()
      AND (p.leased_until IS NULL OR p.leased_until <= NOW()) ORDER BY r.id LIMIT 5`, [valorantEventId, maxAttempts]);
    const jobs = [];
    for (const row of rows) {
      const leaseToken = randomUUID();
      await c.execute(`UPDATE valorant_pre_show_players SET lease_token = ?, leased_until = DATE_ADD(NOW(), INTERVAL 2 MINUTE),
        delivery_attempts = delivery_attempts + 1 WHERE reference_code = ? AND selection_revision = ?`,
      [leaseToken, row.reference_code, row.selection_revision]);
      jobs.push({ reference: String(row.reference_code), revision: String(row.selection_revision), leaseToken,
        discordUsername: String(row.discord_username), discordId: row.discord_id ? String(row.discord_id) : null });
    }
    return { ...schedule, jobs };
  });
}

async function leasedPlayer(c: PoolConnection, lease: DeliveryLease) {
  const [rows] = await c.execute<RowDataPacket[]>(`SELECT p.discord_id ${selected}
    AND p.reference_code = ? AND p.selection_revision = ? AND p.lease_token = ? AND p.leased_until > NOW()`,
  [valorantEventId, lease.reference, lease.revision, lease.leaseToken]);
  if (!rows[0]) communityError("This selection or delivery changed.");
  return rows[0];
}

export async function bindPreShowRecipient(lease: DeliveryLease, discordId: string) {
  await ensurePreShowTable();
  return communityEventTransaction(valorantEventId, async (c, event) => {
    const player = await leasedPlayer(c, lease);
    if (Date.now() >= closesAt || ["closed", "complete"].includes(event.settings.status)) communityError("Pre-show notifications are closed.");
    if (player.discord_id && player.discord_id !== discordId) communityError("The Discord account for this selection has already been verified.");
    const [duplicates] = await c.execute<RowDataPacket[]>(`SELECT p.reference_code ${selected} AND p.discord_id = ? AND p.reference_code <> ? LIMIT 1`,
    [valorantEventId, discordId, lease.reference]);
    if (duplicates.length) return { status: "duplicate-account" as const };
    await c.execute("UPDATE valorant_pre_show_players SET discord_id = ? WHERE reference_code = ? AND selection_revision = ?",
    [discordId, lease.reference, lease.revision]);
    return { status: "linked" as const };
  });
}

export async function finishPreShowDelivery(lease: DeliveryLease, status: PreShowDeliveryOutcome) {
  await ensurePreShowTable();
  return communityEventTransaction(valorantEventId, async (c) => {
    const player = await leasedPlayer(c, lease);
    if (status === "sent" && !player.discord_id) communityError("Verify the recipient before recording delivery.");
    await c.execute(`UPDATE valorant_pre_show_players SET delivery_status = ?, lease_token = NULL, leased_until = NULL,
      next_attempt_at = DATE_ADD(NOW(), INTERVAL 2 MINUTE) WHERE reference_code = ? AND selection_revision = ?`,
    [status, lease.reference, lease.revision]);
    return { success: true };
  });
}

export async function retryPreShowDelivery(reference: string) {
  await ensurePreShowTable();
  return communityEventTransaction(valorantEventId, async (c, event) => {
    if (Date.now() >= closesAt || ["closed", "complete"].includes(event.settings.status)) communityError("Pre-show notifications are closed.");
    const [result] = await c.execute<ResultSetHeader>(`UPDATE valorant_pre_show_players p JOIN community_registrations r
      ON r.reference_code = p.reference_code AND r.revision = p.selection_revision
      SET p.delivery_status = 'pending', p.delivery_attempts = 0, p.next_attempt_at = NOW()
      WHERE r.event_id = ? AND r.status = 'accepted' AND p.reference_code = ? AND p.delivery_status <> 'sent'
      AND (p.leased_until IS NULL OR p.leased_until <= NOW())`, [valorantEventId, reference]);
    if (!result.affectedRows) communityError("The DM is already delivered, being attempted, or waiting for its first attempt.");
    return { success: true };
  });
}

export async function preShowPlayerStatus(reference: string) {
  await ensurePreShowTable();
  const [rows] = await getDbPool().execute<RowDataPacket[]>(`SELECT p.delivery_status, p.delivery_attempts, p.check_in_position, p.checked_in_ms
    ${selected} AND p.reference_code = ?`, [valorantEventId, reference]);
  const player = rows[0];
  return { deliveryStatus: player?.delivery_status ?? "pending", canRetry: Boolean(player && player.delivery_status !== "sent" && Date.now() < closesAt),
    attempts: Number(player?.delivery_attempts || 0), maxAttempts, opensAt: preShowCheckInOpensAt, closesAt: preShowCheckInClosesAt,
    checkIn: player?.check_in_position ? { checkedAt: new Date(Number(player.checked_in_ms)).toISOString(), ...preShowGame(Number(player.check_in_position)) } : null };
}

export async function checkInPreShowPlayer(discordId: string) {
  await ensurePreShowTable();
  return communityEventTransaction(valorantEventId, async (c, event) => {
    const [rows] = await c.execute<RowDataPacket[]>(`SELECT p.reference_code, p.selection_revision, p.discord_id, p.check_in_position, p.checked_in_ms
      ${selected}`, [valorantEventId]);
    const player = rows.find((row) => row.discord_id === discordId);
    if (!player) communityError("We couldn't match your Discord account to an accepted 1v1 entry. Contact a pre-show organiser if you've been selected.", 404);
    if (player.check_in_position) return { ...preShowGame(Number(player.check_in_position)), checkedAt: new Date(Number(player.checked_in_ms)).toISOString() };
    const now = Date.now();
    if (now < opensAt) return { status: "upcoming" as const, opensAt: preShowCheckInOpensAt, closesAt: preShowCheckInClosesAt };
    if (now >= closesAt || ["closed", "complete"].includes(event.settings.status)) communityError("1v1 check-in has closed. Contact a pre-show organiser for help.");
    const taken = new Set(rows.map((row) => Number(row.check_in_position)));
    const position = Array.from({ length: preShowPlayerLimit }, (_, index) => index + 1).find((slot) => !taken.has(slot));
    if (!position) communityError("All 1v1 check-in spots are taken. Contact a pre-show organiser for help.");
    const game = preShowGame(position);
    await c.execute(`UPDATE valorant_pre_show_players SET check_in_position = ?, checked_in_ms = ?
      WHERE reference_code = ? AND selection_revision = ?`, [position, now, player.reference_code, player.selection_revision]);
    await c.execute(`INSERT INTO community_event_history (event_id, reference_code, actor_id, action, detail)
      VALUES (?, ?, ?, 'pre_show_checked_in', ?)`, [valorantEventId, player.reference_code, discordId, JSON.stringify(game)]);
    return { ...game, checkedAt: new Date(now).toISOString() };
  });
}
