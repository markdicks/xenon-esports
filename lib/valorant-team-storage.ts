import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { RowDataPacket } from "mysql2/promise";
import { ensureBracketTables } from "@/lib/brackets";
import { valorantEventId } from "@/lib/community-contract";
import { getDbPool } from "@/lib/db";

let initialized: Promise<void> | undefined;
let retryAt = 0;

async function initializeIntake() {
  const db = getDbPool();
  try {
    const [rows] = await db.execute<RowDataPacket[]>("SELECT event_id FROM valorant_team_intake WHERE event_id = ?", [valorantEventId]);
    if (rows[0]) return;
  } catch (error) {
    if ((error as { code?: string }).code !== "ER_NO_SUCH_TABLE") throw error;
  }

  // The release migration is bundled with the server. Each statement is
  // idempotent, and the intake row is inserted only after the tables exist.
  const sql = await readFile(join(process.cwd(), "sql", "016_valorant_teams.sql"), "utf8");
  await ensureBracketTables();
  for (const statement of sql.replace(/^\s*--[^\r\n]*/gm, "").split(";")) {
    if (statement.trim()) await db.query(statement);
  }
}

export async function ensureValorantTeamIntake() {
  if (Date.now() < retryAt) throw new Error("Valorant team storage is unavailable");
  initialized ??= initializeIntake().catch((error) => {
    initialized = undefined;
    retryAt = Date.now() + 30_000;
    console.error("Valorant team storage initialization failed", {
      code: (error as { code?: string }).code || "UNAVAILABLE",
    });
    throw error;
  });
  await initialized;
}
