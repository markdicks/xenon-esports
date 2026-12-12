import { bracketId } from "@/lib/bracket-contract";
import { publicTournamentCountdowns } from "@/lib/tournament-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store, max-age=0", "X-Robots-Tag": "noindex, nofollow, noarchive", "Referrer-Policy": "no-referrer" };

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = bracketId.safeParse((await params).id);
  if (!id.success) return Response.json({ error: "Countdown unavailable." }, { status: 404, headers });
  try {
    const countdowns = await publicTournamentCountdowns(id.data, new URL(request.url).searchParams.get("view") === "intermission");
    if (!countdowns) return Response.json({ error: "Countdown unavailable." }, { status: 404, headers });
    return Response.json(countdowns, { headers });
  } catch {
    return Response.json({ error: "Countdown temporarily unavailable." }, { status: 503, headers });
  }
}
