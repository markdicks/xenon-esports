import type { RowDataPacket } from "mysql2/promise";
import { getDbPool } from "@/lib/db";
import { storedBroadcastLogo } from "@/lib/valorant-logo";
import { normalizeTeamIdentity } from "@/lib/valorant-team-contract";

type LogoSignup = RowDataPacket & {
  id: number | string;
  bracket_id: string;
  team_name: string;
  captain_id: string;
  has_logo: number;
  intake_bracket_id: string | null;
  assigned_captain: string | null;
  bracket_captains: Record<string, string> | string | null;
};

const assignedCaptain = "JSON_UNQUOTE(JSON_EXTRACT(a.settings, CONCAT('$.captains.', JSON_QUOTE(?))))";
const eligibleSignups = `FROM event_brackets b
  LEFT JOIN valorant_team_intake i ON BINARY i.event_id = BINARY b.event_id
  LEFT JOIN event_tournament_admin a ON a.bracket_id = b.id
  JOIN event_brackets source ON source.guild_id = b.guild_id AND source.event_id = b.event_id
    AND (source.id = b.id OR COALESCE(JSON_UNQUOTE(JSON_EXTRACT(a.settings, '$.rehearsal')), 'false') = 'false')
  JOIN valorant_teams t ON t.bracket_id = source.id
  WHERE b.id = ? AND b.published = 1 AND JSON_UNQUOTE(JSON_EXTRACT(b.state, ?)) = BINARY ?
    AND COALESCE(JSON_CONTAINS(JSON_EXTRACT(b.state, '$.withdrawnSeeds'), ?), 0) = 0
    AND JSON_EXTRACT(t.roster, '$.withdrawal') IS NULL
    AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(t.roster, '$.entryType')), 'team') = 'team'
    AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(t.roster, '$.lateRequest.status')), 'approved') = 'approved'`;

const nameSeparators = new RegExp("[^\\p{L}\\p{N}\\p{M}]", "gu");
const compactName = (name: string) => normalizeTeamIdentity(name).replace(nameSeparators, "");

function matchingLogoSignups(rows: LogoSignup[], bracketId: string, name: string) {
  const identity = normalizeTeamIdentity(name);
  const exact = rows.filter((row) => normalizeTeamIdentity(row.team_name) === identity);
  // A registration on the broadcast bracket or the current intake has priority over older records.
  const preferred = exact.find((row) => row.bracket_id === bracketId) ?? exact.find((row) => row.bracket_id === row.intake_bracket_id);
  const captainList = rows[0]?.bracket_captains;
  const assignments = typeof captainList === "string" ? JSON.parse(captainList) as Record<string, string> : captainList;
  const assigned = rows[0]?.assigned_captain;
  const captain = assigned && Object.values(assignments ?? {}).filter((value) => value === assigned).length === 1 ? assigned : null;
  const canonical = preferred ? exact.filter((row) => row.bracket_id === bracketId || row.bracket_id === row.intake_bracket_id || row.captain_id === preferred.captain_id)
    : exact.filter((row) => row.captain_id === captain);
  if (!canonical.length && new Set(exact.map((row) => row.captain_id)).size === 1) canonical.push(...exact);
  if (canonical.some((row) => row.has_logo)) return canonical.filter((row) => row.has_logo);

  const sameCaptain = captain ? rows.filter((row) => row.captain_id === captain) : [];
  const captainSignup = sameCaptain.find((row) => row.bracket_id === bracketId) ?? sameCaptain.find((row) => row.bracket_id === row.intake_bracket_id);
  const captainNames = new Set(sameCaptain.map((row) => normalizeTeamIdentity(row.team_name)));
  if (captainSignup || captainNames.size === 1) {
    const linkedName = normalizeTeamIdentity(captainSignup?.team_name ?? sameCaptain[0].team_name);
    const linkedLogos = sameCaptain.filter((row) => row.has_logo && normalizeTeamIdentity(row.team_name) === linkedName);
    if (linkedLogos.length) return linkedLogos;
  }

  if (exact.length) return [];
  const shortName = compactName(name);
  const similar = shortName ? rows.filter((row) => compactName(row.team_name) === shortName) : [];
  const distinct = new Set(similar.map((row) => `${row.captain_id}:${normalizeTeamIdentity(row.team_name)}`));
  return distinct.size === 1 ? similar.filter((row) => row.has_logo) : [];
}

export async function publicObsTeamLogo(id: string, seed: string, name: string) {
  const db = getDbPool();
  const target = [id, `$.entrants[${Number(seed) - 1}]`, name, seed];
  const [rows] = await db.execute<LogoSignup[]>(`SELECT t.id, t.bracket_id, t.team_name, t.captain_id, t.logo IS NOT NULL AS has_logo,
    i.bracket_id AS intake_bracket_id, ${assignedCaptain} AS assigned_captain,
    JSON_EXTRACT(a.settings, '$.captains') AS bracket_captains ${eligibleSignups}
    ORDER BY t.bracket_id = b.id DESC, t.bracket_id = i.bracket_id DESC, t.id DESC`, [name, ...target]);
  for (const signup of matchingLogoSignups(rows, id, name)) {
    const [logos] = await db.execute<RowDataPacket[]>(`SELECT t.logo ${eligibleSignups}
      AND t.id = ? AND BINARY t.team_name = BINARY ? AND t.captain_id = ? AND ${assignedCaptain} <=> ? LIMIT 1`,
    [...target, signup.id, signup.team_name, signup.captain_id, name, signup.assigned_captain]);
    const logo = await storedBroadcastLogo(logos[0]?.logo);
    if (logo) return logo;
  }
  return null;
}
