import { z } from "zod";
import { getRocketLeagueRosters } from "@/app/teams/rosters";
import { authorizeBot, meetingJson, readMeetingJson } from "@/lib/meeting-api";
import { botStorageFailure } from "@/lib/bot-api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const input = z.object({ guildId: z.string().regex(/^\d{17,20}$/) }).strict();

export async function POST(request: Request) {
  if (!authorizeBot(request)) return meetingJson({ error: "Unauthorized" }, 401);
  let parsed;
  try { parsed = input.safeParse(await readMeetingJson(request, 512)); }
  catch { return meetingJson({ error: "Invalid preview request" }, 400); }
  if (!parsed.success) return meetingJson({ error: "Invalid preview request" }, 400);
  const { guildId } = parsed.data;
  if (process.env.DISCORD_GUILD_ID && process.env.DISCORD_GUILD_ID !== guildId) return meetingJson({ error: "This server cannot preview Teams" }, 403);
  try {
    return meetingJson({ rosters: await getRocketLeagueRosters(guildId) });
  } catch (error) {
    const failure = botStorageFailure(error, "management", "read", request);
    console.error("Teams preview unavailable", failure.diagnostic);
    return meetingJson(failure.body, 503);
  }
}
