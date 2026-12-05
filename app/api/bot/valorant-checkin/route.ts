import { z } from "zod";
import { authorizeBot, meetingJson, readMeetingJson } from "@/lib/meeting-api";
import { safeCommunityFailure } from "@/lib/community-security";
import { discordId } from "@/lib/valorant-team-contract";
import { checkInValorantCaptain } from "@/lib/valorant-operations";

export const runtime = "nodejs";
const input = z.object({ guildId: discordId, captainId: discordId }).strict();

export async function POST(request: Request) {
  if (!authorizeBot(request)) return meetingJson({ error: "Unauthorized" }, 401);
  let parsed;
  try { parsed = input.safeParse(await readMeetingJson(request, 1000)); }
  catch { return meetingJson({ error: "Invalid check-in." }, 400); }
  if (!parsed.success) return meetingJson({ error: "Invalid check-in." }, 400);
  try {
    return meetingJson(await checkInValorantCaptain(parsed.data.guildId, parsed.data.captainId));
  } catch (error) {
    const failure = safeCommunityFailure(error);
    return meetingJson({ error: failure.error }, failure.status);
  }
}
