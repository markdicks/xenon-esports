import { captainMembershipSchema } from "@/lib/valorant-team-contract";

function verificationSettings() {
  const token = process.env.WEBSITE_BOT_TOKEN;
  try {
    const origin = new URL(process.env.DISCORD_BOT_URL || "");
    if (token && origin.protocol === "https:" && !origin.username && !origin.password) {
      return { token, endpoint: new URL("/api/website/valorant-captain", origin) };
    }
  } catch { /* Leave signup unavailable without a configured verifier. */ }
  return null;
}

export const captainVerifierConfigured = () => Boolean(verificationSettings());

export async function verifyValorantCaptain(captain: string) {
  const settings = verificationSettings();
  if (!settings) throw new Error("Discord verification is unavailable");
  const response = await fetch(settings.endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${settings.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ captain }),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("Discord verification is unavailable");
  return captainMembershipSchema.parse(await response.json());
}
