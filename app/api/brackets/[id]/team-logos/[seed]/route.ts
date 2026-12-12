import { bracketId } from "@/lib/bracket-contract";
import { publicObsTeamLogo } from "@/lib/obs-team-logo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store, max-age=0", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow, noarchive" };

export async function GET(request: Request, { params }: { params: Promise<{ id: string; seed: string }> }) {
  const { id, seed } = await params;
  const name = new URL(request.url).searchParams.get("team");
  if (!bracketId.safeParse(id).success || !/^[1-9]\d{0,4}$/.test(seed) || !name || name.length > 80) {
    return new Response(null, { status: 404, headers });
  }
  try {
    const logo = await publicObsTeamLogo(id, seed, name);
    if (!logo) return new Response(null, { status: 404, headers });
    return new Response(new Uint8Array(logo), { headers: { ...headers, "Content-Type": "image/webp" } });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
