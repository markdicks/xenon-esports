import { z } from "zod";
import { assertCommunityOrigin, safeCommunityFailure, validateCommunityInteraction } from "@/lib/community-security";
import { meetingJson, readMeetingJson } from "@/lib/meeting-api";
import { signupContactNote, teamLogoMaxBytes, teamLogoSchema, valorantSignupReference } from "@/lib/valorant-team-contract";
import { valorantSignupDetails } from "@/lib/valorant-operations";

export const runtime = "nodejs";
const scope = { reference: valorantSignupReference, proof: z.string().max(200) };
const input = z.discriminatedUnion("action", [
  z.object({ ...scope, action: z.literal("load") }).strict(),
  z.object({ ...scope, action: z.literal("save"), revision: z.string().regex(/^[a-f0-9]{64}$/),
    trackers: z.array(z.string().trim().max(400)).min(1).max(6), contactNote: signupContactNote, logo: teamLogoSchema }).strict(),
]);

export async function POST(request: Request) {
  try {
    assertCommunityOrigin(request);
    let parsed;
    try { parsed = input.safeParse(await readMeetingJson(request, Math.ceil(teamLogoMaxBytes / 3) * 4 + 12000)); }
    catch { return meetingJson({ error: "Invalid signup details." }, 400); }
    if (!parsed.success) return meetingJson({ error: "Check the signup reference and optional details." }, 400);
    const v = parsed.data;
    const identity = validateCommunityInteraction(request, v.proof);
    const data = await valorantSignupDetails(v.reference, identity.voterHash, v.action === "save" ? v : undefined);
    return meetingJson({ details: data });
  } catch (error) {
    const failure = safeCommunityFailure(error);
    return meetingJson({ error: failure.error }, failure.status);
  }
}
