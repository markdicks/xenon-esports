import type { Metadata } from "next";
import { TeamsPreview } from "./teams-preview";

export const metadata: Metadata = { title: "Teams preview", robots: { index: false, follow: false, noarchive: true } };

export default function TeamsPreviewPage() {
  const origins = ["https://bot.xenonesports.online", "https://xenondiscordbot.onrender.com"];
  try {
    const bot = new URL(process.env.DISCORD_BOT_URL || "");
    if (bot.protocol === "https:" || (process.env.NODE_ENV === "development" && ["localhost", "127.0.0.1"].includes(bot.hostname))) origins.push(bot.origin);
  } catch { /* Use the standard bot origins when no custom origin is set. */ }
  return <TeamsPreview origins={origins} />;
}
