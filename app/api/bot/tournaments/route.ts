import { z } from "zod";
import { bracketId, matchId, seriesScoreSchema } from "@/lib/bracket-contract";
import { authorizeBot, meetingJson, readMeetingJson } from "@/lib/meeting-api";
import { adoptTournament, createRehearsal, editTournament, listTournaments, tournamentDetail, tournamentHistory } from "@/lib/tournaments";
import { tournamentScheduleSchema } from "@/lib/tournament-schedule";
import { captainRankAction, rankAdminSchema, rankCaptainSchema, rankWorkerSchema, tournamentRankAdmin, tournamentRankWorker } from "@/lib/tournament-ranks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const discordId = z.string().regex(/^\d{17,20}$/);
const ids = z.array(discordId).max(250);
const actor = { guildId: discordId, actorId: discordId, actorName: z.string().trim().min(1).max(120),
  owner: z.boolean(), communityManager: z.boolean(), roleIds: ids };
const tournament = { ...actor, id: bracketId };
const match = { ...tournament, matchId };
const resultRevision = z.union([z.string().uuid(), z.string().regex(/^[A-Za-z0-9_-]{43}$/)]);
const name = (length: number) => z.string().trim().min(1).max(length).regex(/^[^\x00-\x1f\x7f]+$/);
const schema = z.discriminatedUnion("action", [
  z.object({ ...actor, action: z.literal("list") }).strict(),
  z.object({ ...actor, action: z.literal("create-test"), requestId: z.string().uuid(), name: name(100), sourceId: bracketId.optional() }).strict(),
  z.object({ ...tournament, action: z.literal("adopt") }).strict(),
  z.object({ ...tournament, action: z.literal("detail") }).strict(),
  z.object({ ...tournament, action: z.literal("history"), before: z.number().int().positive().safe().nullable() }).strict(),
  z.object({ ...tournament, action: z.literal("ranks"), rank: rankAdminSchema }).strict(),
  z.object({ action: z.literal("rank-captain"), rank: rankCaptainSchema }).strict(),
  z.object({ action: z.literal("rank-worker"), rank: rankWorkerSchema }).strict(),
  z.object({ ...tournament, action: z.literal("overview") }).strict(),
  z.object({ ...tournament, action: z.literal("roles"), accessRoleIds: ids }).strict(),
  z.object({ ...tournament, action: z.literal("entrants"), revision: z.string().uuid(), entrants: z.array(name(80)).min(2).max(256) }).strict(),
  z.object({ ...tournament, action: z.literal("convert-double"), revision: z.string().uuid() }).strict(),
  z.object({ ...tournament, action: z.literal("captain"), team: name(80), captainId: discordId }).strict(),
  z.object({ ...tournament, action: z.literal("sharing"), enabled: z.boolean() }).strict(),
  z.object({ ...match, action: z.enum(["prepare", "veto-links", "begin", "focus", "cancel"]) }).strict(),
  z.object({ ...match, action: z.literal("prepare-notice"), revision: z.string().uuid() }).strict(),
  z.object({ ...match, action: z.literal("delivery"), generation: z.string().uuid(), side: z.union([z.literal(0), z.literal(1)]),
    scheduledNotice: z.boolean().optional(), noticeStartsAt: z.iso.datetime().optional() }).strict(),
  z.object({ ...match, action: z.literal("lobby"), code: z.string().trim().max(48).regex(/^[A-Za-z0-9-]*$/) }).strict(),
  z.object({ ...match, action: z.literal("score"), revision: resultRevision, score: seriesScoreSchema, confirmReset: z.boolean() }).strict(),
  z.object({ ...match, action: z.literal("map-result"), revision: resultRevision, game: z.number().int().min(1).max(5),
    score: z.object({ a: z.number().int().min(0).max(99), b: z.number().int().min(0).max(99) }).strict(), confirmReset: z.boolean().default(false) }).strict(),
  z.object({ ...match, action: z.literal("walkover"), revision: resultRevision, winner: z.enum(["a", "b"]).nullable(),
    reason: name(250), confirmReset: z.boolean() }).strict(),
  z.object({ ...match, action: z.literal("dq-preview"), revision: z.string().uuid(), side: z.enum(["a", "b"]) }).strict(),
  z.object({ ...match, action: z.literal("disqualify"), revision: z.string().uuid(), side: z.enum(["a", "b"]), reason: name(250) }).strict(),
  z.object({ ...tournament, action: z.literal("schedule"), revision: z.string().uuid(), schedule: tournamentScheduleSchema }).strict(),
  z.object({ ...match, action: z.literal("match-start"), revision: z.string().uuid(), startsAt: z.iso.datetime().nullable() }).strict(),
  z.object({ ...tournament, action: z.literal("broadcast-start"), revision: z.string().uuid(), startsAt: z.iso.datetime().nullable() }).strict(),
  z.object({ ...tournament, action: z.literal("intermission-matches"), revision: z.string().uuid(),
    matches: z.object({ "1": matchId.nullable(), "2": matchId.nullable() }).strict() }).strict(),
]);

export async function POST(request: Request) {
  if (!authorizeBot(request)) return meetingJson({ error: "Unauthorized" }, 401);
  let body;
  try { body = schema.safeParse(await readMeetingJson(request, 48000)); }
  catch { return meetingJson({ error: "Invalid tournament request." }, 400); }
  if (!body.success) {
    const issue = body.error.issues[0];
    return meetingJson({ error: issue?.path[0] === "schedule" ? issue.message : "Check the tournament details and try again." }, 400);
  }
  const input = body.data;
  try {
    if (input.action === "list") return meetingJson(await listTournaments(input));
    if (input.action === "create-test") return meetingJson(await createRehearsal(input, input.requestId, input.name, input.sourceId));
    if (input.action === "adopt") return meetingJson(await adoptTournament(input, input.id));
    if (input.action === "detail") return meetingJson(await tournamentDetail(input, input.id));
    if (input.action === "history") return meetingJson(await tournamentHistory(input, input.id, input.before));
    if (input.action === "ranks") return meetingJson(await tournamentRankAdmin(input, input.id, input.rank));
    if (input.action === "rank-captain") return meetingJson(await captainRankAction(input.rank));
    if (input.action === "rank-worker") return meetingJson(await tournamentRankWorker(input.rank));
    if (input.action === "roles") return meetingJson(await editTournament(input, input.id, { action: "roles", roleIds: input.accessRoleIds }));
    return meetingJson(await editTournament(input, input.id, input));
  } catch (error) {
    const problem = error as { status?: number; message?: string; code?: string };
    if (problem.status && [400, 403, 404, 409].includes(problem.status)) return meetingJson({ error: problem.message }, problem.status);
    console.error("Tournament storage unavailable", { code: problem.code || "UNAVAILABLE" });
    return meetingJson({ error: "Tournament services are temporarily unavailable." }, 503);
  }
}
