import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";

export const runtime = "nodejs";
export const dynamic = "force-static";

export async function GET() {
  const [artwork, font] = await Promise.all([
    sharp(join(process.cwd(), "public", "branding", "socials-banner.webp")).resize({ width: 1340 }).png().toBuffer(),
    readFile(join(process.cwd(), "assets", "fonts", "space-grotesk", "SpaceGrotesk-Bold.ttf")),
  ]);
  const brandArt = `data:image/png;base64,${artwork.toString("base64")}`;

  return new ImageResponse(
    <div style={{ position: "relative", display: "flex", width: "100%", height: "100%", background: "#0b0815", color: "#f7f6ff", fontFamily: "Space Grotesk", fontWeight: 700 }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders its own image primitives. */}
      <img alt="" src={brandArt} width={1340} height={447} style={{ position: "absolute", top: 92, left: 172 }} />
      <div style={{ display: "flex", position: "absolute", top: 0, left: 0, width: "100%", height: "100%", background: "linear-gradient(90deg, #0b0815 20%, #0b0815 33%, rgba(11, 8, 21, 0) 67%)" }} />
      <div style={{ display: "flex", position: "absolute", top: 0, left: 0, width: "100%", height: "100%", background: "linear-gradient(0deg, #0b0815 12%, rgba(11, 8, 21, 0) 35%, rgba(11, 8, 21, 0) 65%, #0b0815 88%)" }} />
      <div style={{ display: "flex", position: "absolute", top: 24, left: 24, width: 1152, height: 582, border: "1px solid #372b55", borderRadius: 20 }} />
      <div style={{ display: "flex", marginLeft: 82, flexDirection: "column", justifyContent: "center" }}>
        <div style={{ color: "#c7b3ff", fontSize: 31, letterSpacing: 5 }}>XENON ESPORTS</div>
        <div style={{ fontSize: 126, lineHeight: 1.04, letterSpacing: -7, marginLeft: -5 }}>Socials</div>
        <div style={{ marginTop: 15, color: "#d9cdee", fontSize: 30 }}>Official channels and links</div>
      </div>
    </div>,
    { width: 1200, height: 630, fonts: [{ name: "Space Grotesk", data: font, weight: 700, style: "normal" }] },
  );
}
