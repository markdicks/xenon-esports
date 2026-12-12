import { bracketId } from "@/lib/bracket-contract";
import { isIntermissionStream } from "@/lib/stream-intermission";
import { publicTournamentCountdowns } from "@/lib/tournament-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store, max-age=0", "X-Robots-Tag": "noindex, nofollow, noarchive", "Referrer-Policy": "no-referrer" };

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = bracketId.safeParse((await params).id);
  if (!id.success) return Response.json({ error: "Countdown unavailable." }, { status: 404, headers });
  const search = new URL(request.url).searchParams;
  const stream = search.get("stream");
  const requestedView = search.get("view");
  const view = requestedView === "animated-intermission" || requestedView === "stream-lineup" || requestedView === "intermission" ? requestedView : undefined;
  if (!isIntermissionStream(stream) && (stream !== null || (view && view !== "intermission"))) return Response.json({ error: "Countdown unavailable." }, { status: 404, headers });
  try {
    const countdowns = await publicTournamentCountdowns(id.data, Boolean(view), stream ?? undefined, view);
    if (!countdowns) return Response.json({ error: "Countdown unavailable." }, { status: 404, headers });
    return Response.json(countdowns, { headers });
  } catch {
    return Response.json({ error: "Countdown temporarily unavailable." }, { status: 503, headers });
  }
}
