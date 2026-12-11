import { z } from "zod";
import { authorizeBot, meetingJson, readMeetingJson } from "@/lib/meeting-api";
import { botStorageFailure } from "@/lib/bot-api-errors";
import { bracketConfigSchema, bracketId, matchId, seriesScoreSchema, tournamentSetupSchema } from "@/lib/bracket-contract";
import { eventIdSchema } from "@/lib/community-contract";
import { bracketDetail, changeBracket, createBracket, listBrackets } from "@/lib/brackets";
import { checkInReminderResult, staffCheckInReason, staffValorantTeamSchema, valorantSignupReference, valorantWithdrawalReason, valorantWithdrawalStatus } from "@/lib/valorant-team-contract";
import { assignValorantSolo, createValorantTeamFromSolos, listValorantSoloOptions, listValorantTeams, reviewValorantLateSignup, setValorantTeamIntake, valorantTeamDetail, withdrawValorantTeam } from "@/lib/valorant-teams";
import { claimValorantReminder, finishValorantReminder, overrideValorantCheckIn } from "@/lib/valorant-operations";
import { manageValorantSeeding } from "@/lib/valorant-seeding";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function json(body: unknown, status = 200) { const r = meetingJson(body, status); r.headers.set("X-Xenon-Brackets", "1"); return r; }
const actor = { guildId: z.string().regex(/^\d{17,20}$/), actorId: z.string().regex(/^\d{17,20}$/), actorName: z.string().trim().min(1).max(120), access: z.literal(true) };
const target = { ...actor, id: bracketId, revision: z.string().uuid() };
const cursor = z.number().int().positive().safe().nullable().default(null);
const schema = z.discriminatedUnion("action", [
  z.object({ ...actor, action: z.literal("list") }).strict(),
  z.object({ ...actor, action: z.literal("detail"), id: bracketId }).strict(),
  z.object({ ...actor, action: z.literal("create"), eventId: eventIdSchema, requestId: z.string().uuid(), config: bracketConfigSchema }).strict(),
  z.object({ ...target, action: z.literal("configure"), config: bracketConfigSchema, confirmReset: z.boolean().default(false) }).strict(),
  z.object({ ...target, action: z.literal("tournament-configure"), config: tournamentSetupSchema, confirmReset: z.boolean().default(false) }).strict(),
  z.object({ ...actor, action: z.literal("teams"), after: cursor, awaitingCheckIn: z.boolean().default(false), pendingRequests: z.boolean().default(false) }).strict(),
  z.object({ ...actor, action: z.literal("team"), reference: valorantSignupReference }).strict(),
  z.object({ ...actor, action: z.literal("review-signup"), reference: valorantSignupReference, approved: z.boolean() }).strict(),
  z.object({ ...actor, action: z.literal("solo-options"), teamReference: valorantSignupReference.optional(), search: z.string().trim().max(80).default(""), after: cursor }).strict(),
  z.object({ ...actor, action: z.literal("assign-solo"), teamReference: valorantSignupReference, soloReference: valorantSignupReference }).strict(),
  staffValorantTeamSchema.safeExtend({ ...actor, action: z.literal("create-team-from-solos") }).strict(),
  z.object({ ...actor, action: z.literal("withdraw-team"), admin: z.literal(true), reference: valorantSignupReference,
    status: valorantWithdrawalStatus, reason: valorantWithdrawalReason.default("") }).strict(),
  z.object({ ...actor, action: z.literal("check-in-override"), reference: valorantSignupReference, revision: z.string().uuid().nullable(), checked: z.boolean(), reason: staffCheckInReason }).strict(),
  z.object({ ...actor, action: z.literal("claim-check-in-reminder"), reference: valorantSignupReference }).strict(),
  z.object({ ...actor, action: z.literal("finish-check-in-reminder"), reference: valorantSignupReference, attempt: z.string().uuid(), status: checkInReminderResult }).strict(),
  z.object({ ...actor, action: z.literal("team-intake"), open: z.boolean() }).strict(),
  z.object({ ...actor, action: z.literal("generate-checkin-bracket"), admin: z.literal(true), owner: z.boolean() }).strict(),
  z.object({ ...actor, action: z.literal("finalize-checkin-seeds"), admin: z.literal(true), owner: z.boolean() }).strict(),
  z.object({ ...actor, action: z.literal("finalize-due-seeds") }).strict(),
  z.object({ ...target, action: z.literal("score"), matchId, score: seriesScoreSchema, confirmReset: z.boolean().default(false) }).strict(),
  z.object({ ...target, action: z.literal("sharing"), enabled: z.boolean(), listOnEventPage: z.boolean().optional() }).strict(),
  z.object({ ...target, action: z.literal("reset"), confirmed: z.literal(true) }).strict(),
]);
export async function POST(request: Request) {
  if (!authorizeBot(request)) return json({ error: "Unauthorized" }, 401);
  let parsed; try { parsed = schema.safeParse(await readMeetingJson(request, 24000)); } catch { return json({ error: "Invalid bracket request." }, 400); }
  if (!parsed.success) return json({ error: "Check the bracket or signup details." }, 400);
  const v = parsed.data;
  try {
    if (v.action === "list") return json(await listBrackets(v.guildId));
    if (v.action === "detail") return json(await bracketDetail(v.guildId, v.id));
    if (v.action === "create") return json(await createBracket(v), 201);
    if (v.action === "teams") return json(await listValorantTeams(v.guildId, v.after, v.awaitingCheckIn, v.pendingRequests));
    if (v.action === "team") return json(await valorantTeamDetail(v.guildId, v.reference));
    if (v.action === "review-signup") return json(await reviewValorantLateSignup(v, v.reference, v.approved));
    if (v.action === "solo-options") return json(await listValorantSoloOptions(v.guildId, v.teamReference, v.search, v.after));
    if (v.action === "assign-solo") return json(await assignValorantSolo(v, v.teamReference, v.soloReference));
    if (v.action === "create-team-from-solos") return json(await createValorantTeamFromSolos(v, v), 201);
    if (v.action === "withdraw-team") return json(await withdrawValorantTeam(v, v.reference, v.status, v.reason));
    if (v.action === "check-in-override") return json(await overrideValorantCheckIn(v, v.reference, v.revision, v.checked, v.reason));
    if (v.action === "claim-check-in-reminder") return json(await claimValorantReminder(v, v.reference));
    if (v.action === "finish-check-in-reminder") return json(await finishValorantReminder(v, v.reference, v.attempt, v.status));
    if (v.action === "team-intake") return json(await setValorantTeamIntake(v, v.open));
    if (v.action === "generate-checkin-bracket") return json(await manageValorantSeeding(v, "generate"));
    if (v.action === "finalize-checkin-seeds") return json(await manageValorantSeeding(v, "finalize"));
    if (v.action === "finalize-due-seeds") return json(await manageValorantSeeding(v, "due"));
    return json(await changeBracket(v));
  } catch (error) {
    const e = error as { status?: number; message?: string };
    if (e.status && [400, 403, 404, 409].includes(e.status)) return json({ error: e.message }, e.status);
    const failure = botStorageFailure(error, "brackets", ["list", "detail", "teams", "team", "solo-options"].includes(v.action) ? "read" : "save", request);
    console.error("Bracket storage unavailable", failure.diagnostic); return json(failure.body, 503);
  }
}
