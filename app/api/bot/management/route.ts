import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getManagementConfig, managementSchema, saveManagementConfig } from "@/lib/discord-management";
import { botStorageFailure } from "@/lib/bot-api-errors";
import { validTeamRosterImages } from "@/lib/team-roster-images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const id = z.string().regex(/^\d{17,20}$/);
// Up to ten teams can each store ten player photos in the same workspace configuration.
const maximumBodyBytes = 4_000_000;
const update = z.object({ guildId: id, revision: z.string().uuid().nullable(), config: managementSchema, actorId: id }).strict();
function authorized(request: Request) {
  const secret = process.env.WEBSITE_BOT_TOKEN;
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`), actual = Buffer.from(request.headers.get("authorization") || "");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Xenon-Management-Version": "2" } });

export async function GET(request: Request) {
  if (!authorized(request)) return json({ error: "Unauthorized" }, 401);
  const guildId = id.safeParse(new URL(request.url).searchParams.get("guildId"));
  if (!guildId.success) return json({ error: "Invalid server" }, 400);
  try { return json(await getManagementConfig(guildId.data)); }
  catch (error) { const failure = botStorageFailure(error, "management", "read", request); console.error("Bot storage unavailable", failure.diagnostic); return json(failure.body, 503); }
}

export async function PUT(request: Request) {
  if (!authorized(request)) return json({ error: "Unauthorized" }, 401);
  if (Number(request.headers.get("content-length") ?? 0) > maximumBodyBytes) return json({ error: "Request too large" }, 413);
  let value: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) return json({ error: "Invalid JSON" }, 400);
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      length += chunk.byteLength;
      if (length > maximumBodyBytes) {
        await reader.cancel();
        return json({ error: "Request too large" }, 413);
      }
      chunks.push(chunk);
    }
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch { return json({ error: "Invalid JSON" }, 400); }
  const parsed = update.safeParse(value);
  if (!parsed.success) return json({ error: "Check the workspace settings and use a public profile URL for each player’s social platform." }, 400);
  try {
    const { guildId, revision, config, actorId } = parsed.data;
    if (!await validTeamRosterImages(config)) return json({ error: "Player photos must be static 256 × 256 WebP images. Select the photo and crop it again." }, 400);
    const saved = await saveManagementConfig(guildId, revision, config, actorId);
    return saved ? json({ revision: saved }) : json({ error: "Configuration changed. Reload before saving." }, 409);
  } catch (error) { const failure = botStorageFailure(error, "management", "save", request); console.error("Bot storage unavailable", failure.diagnostic); return json(failure.body, 503); }
}
