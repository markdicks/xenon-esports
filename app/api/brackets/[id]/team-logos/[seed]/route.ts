import type { RowDataPacket } from "mysql2/promise";
import { bracketId } from "@/lib/bracket-contract";
import { getDbPool } from "@/lib/db";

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
    // A manually seeded tournament can use uploads from its own event's registration bracket.
    const [rows] = await getDbPool().execute<RowDataPacket[]>(`SELECT t.logo FROM event_brackets b
      LEFT JOIN valorant_team_intake i ON BINARY i.event_id = BINARY b.event_id
      LEFT JOIN event_brackets intake ON intake.id = i.bracket_id AND intake.guild_id = b.guild_id AND intake.event_id = b.event_id
      LEFT JOIN event_tournament_admin a ON a.bracket_id = b.id
      JOIN valorant_teams t ON t.bracket_id = b.id OR (t.bracket_id = intake.id AND
        COALESCE(JSON_UNQUOTE(JSON_EXTRACT(a.settings, '$.rehearsal')), 'false') = 'false')
      WHERE b.id = ? AND b.published = 1 AND JSON_UNQUOTE(JSON_EXTRACT(b.state, ?)) = BINARY ?
      AND BINARY LOWER(t.team_name) = BINARY LOWER(?) AND t.logo IS NOT NULL
      AND JSON_EXTRACT(t.roster, '$.withdrawal') IS NULL
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(t.roster, '$.entryType')), 'team') = 'team'
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(t.roster, '$.lateRequest.status')), 'approved') = 'approved'
      AND COALESCE(JSON_CONTAINS(JSON_EXTRACT(b.state, '$.withdrawnSeeds'), ?), 0) = 0
      ORDER BY t.bracket_id = b.id DESC, BINARY t.team_name = BINARY ? DESC LIMIT 1`,
    [id, `$.entrants[${Number(seed) - 1}]`, name, name, seed, name]);
    if (!Buffer.isBuffer(rows[0]?.logo)) return new Response(null, { status: 404, headers });
    return new Response(new Uint8Array(rows[0].logo), { headers: { ...headers, "Content-Type": "image/webp" } });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
