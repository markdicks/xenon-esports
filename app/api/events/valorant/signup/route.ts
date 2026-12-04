import { assertCommunityOrigin, communitySession, safeCommunityFailure, validateCommunityInteraction } from "@/lib/community-security";
import { meetingJson, readMeetingJson } from "@/lib/meeting-api";
import { DISCORD_INVITE_URL } from "@/lib/public-links";
import { verifyValorantCaptain } from "@/lib/valorant-captain";
import { teamLogoMaxBytes, teamSignupSchema } from "@/lib/valorant-team-contract";
import { prepareTeamSignup, publicTeamSignupStatus, registerValorantTeam, sanitizeTeamLogo, teamSignupHash } from "@/lib/valorant-teams";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const status = await publicTeamSignupStatus();
  try {
    if (!status.available) throw new Error("Signup unavailable");
    if (!status.open) return meetingJson({ ...status, proof: null });
    const session = communitySession(request);
    const response = meetingJson({ ...status, proof: session.proof });
    if (session.cookie) response.headers.set("Set-Cookie", session.cookie);
    return response;
  } catch {
    return meetingJson({ available: false, open: false, proof: null }, 503);
  }
}

export async function POST(request: Request) {
  try {
    assertCommunityOrigin(request);
    const raw = await readMeetingJson(request, Math.ceil(teamLogoMaxBytes / 3) * 4 + 12000);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return meetingJson({ error: "Invalid team signup." }, 400);
    const { proof, ...body } = raw as Record<string, unknown>;
    if (typeof proof !== "string" || proof.length > 200) return meetingJson({ error: "Refresh to start a team signup." }, 403);
    const parsed = teamSignupSchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const player = issue?.path[0] === "players" && typeof issue.path[1] === "number" ? `Player ${issue.path[1] + 1}. `
        : issue?.path[0] === "substitute" ? "Substitute. " : "";
      return meetingJson({ error: player + (issue?.message || "Check your team details.") }, 400);
    }

    const input = parsed.data;
    const identity = validateCommunityInteraction(request, proof);
    const hash = teamSignupHash(input);
    const existing = await prepareTeamSignup(input, hash, identity);
    if (existing) return meetingJson({ success: true, ...existing });

    const captain = await verifyValorantCaptain(input.captainDiscord);
    if (!captain.member) {
      return meetingJson({ code: "CAPTAIN_NOT_IN_DISCORD", error: input.entryType === "solo"
        ? "We couldn't find your account in Xenon Discord. Check your username or join the server, then submit again."
        : "We couldn't find the captain in Xenon Discord. Check their username or ask them to join, then submit again.",
        inviteUrl: DISCORD_INVITE_URL }, 422);
    }
    const logo = await sanitizeTeamLogo(input.logo);
    const saved = await registerValorantTeam(input, captain, logo, hash, identity);
    return meetingJson({ success: true, ...saved }, 201);
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof Error && ["Missing body", "Request too large"].includes(error.message))) {
      return meetingJson({ error: "Invalid team signup. Check the team details and use a logo up to 512 KB." }, 400);
    }
    const failure = safeCommunityFailure(error);
    return meetingJson({ error: failure.error }, failure.status);
  }
}
