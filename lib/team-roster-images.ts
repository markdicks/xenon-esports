import sharp from "sharp";
import type { ManagementConfig } from "@/lib/discord-management";

export async function validTeamRosterImages(config: ManagementConfig) {
  const avatars = config.pillars.flatMap(({ teams, coachProfiles }) => [
    ...(teams || []).flatMap(({ players }) => players || []), ...(coachProfiles || []),
  ].flatMap(({ avatar }) => avatar ? [avatar] : []));
  for (const avatar of new Set(avatars)) {
    try {
      const bytes = Buffer.from(avatar, "base64");
      if (bytes.toString("base64") !== avatar) return false;
      const image = sharp(bytes, { limitInputPixels: 256 * 256, failOn: "warning" });
      const { width, height, format, pages } = await image.metadata();
      if (format !== "webp" || width !== 256 || height !== 256 || (pages ?? 1) !== 1) return false;
    } catch { return false; }
  }
  return true;
}
