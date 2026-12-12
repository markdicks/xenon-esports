import sharp from "sharp";
import { communityError } from "@/lib/community-security";
import { teamLogoMaxBytes, teamLogoTypes, type ValorantTeamInput } from "@/lib/valorant-team-contract";

async function encodeTeamLogo(source: Buffer, expectedType?: string) {
  const image = sharp(source, { limitInputPixels: 4096 * 4096, failOn: "warning" });
  const meta = await image.metadata();
  const type = `image/${meta.format}`;
  if (!teamLogoTypes.some((allowed) => allowed === type) || (expectedType && type !== expectedType) || (meta.pages ?? 1) > 1) {
    throw new Error("Unsupported logo");
  }
  return image.rotate().resize(768, 768, { fit: "inside", withoutEnlargement: true }).webp({ quality: 88 }).toBuffer();
}

export async function sanitizeTeamLogo(logo: ValorantTeamInput["logo"]) {
  if (!logo) return null;
  const source = Buffer.from(logo.base64, "base64");
  if (source.length > teamLogoMaxBytes || source.toString("base64") !== logo.base64) {
    communityError("Use a PNG, JPEG or WebP team logo up to 512 KB.", 400);
  }
  try {
    return await encodeTeamLogo(source, logo.type);
  } catch {
    communityError("The logo could not be read. Use a static PNG, JPEG or WebP up to 4096 × 4096 pixels.", 400);
  }
}

export async function storedBroadcastLogo(source: unknown) {
  if (!Buffer.isBuffer(source) || !source.length || source.length > 2 * 1024 * 1024) return null;
  try { return await encodeTeamLogo(source); }
  catch { return null; }
}
