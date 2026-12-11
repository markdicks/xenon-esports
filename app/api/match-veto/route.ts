import { z } from "zod";
import { meetingJson, readMeetingJson } from "@/lib/meeting-api";
import { captainTokenPattern, captainTournament } from "@/lib/tournaments";
import { vetoAction } from "@/lib/tournament-veto";

export const runtime = "nodejs";
const schema = z.object({ token: z.string().max(160).regex(captainTokenPattern), step: vetoAction }).strict();

export async function POST(request: Request) {
  let parsed;
  try { parsed = schema.safeParse(await readMeetingJson(request, 2000)); }
  catch { return meetingJson({ error: "Invalid match request." }, 400); }
  if (!parsed.success) return meetingJson({ error: "Check your choices or reopen your captain link." }, 400);
  try { return meetingJson(await captainTournament(parsed.data.token, parsed.data.step)); }
  catch (error) {
    const problem = error as { status?: number; message?: string; code?: string };
    if (problem.status && [400, 404, 409].includes(problem.status)) return meetingJson({ error: problem.message }, problem.status);
    console.error("Captain veto unavailable", { code: problem.code || "UNAVAILABLE" });
    return meetingJson({ error: "The match page is temporarily unavailable. Try again shortly." }, 503);
  }
}
