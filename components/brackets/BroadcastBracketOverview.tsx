"use client";

import type { CSSProperties } from "react";
import { broadcastRounds } from "@/lib/bracket-broadcast";
import type { ResolvedMatch } from "@/lib/bracket-contract";
import { StreamSlate } from "./StreamSlate";
import { usePublishedBracket } from "./usePublishedBracket";

const laneNames = { upper: "Upper bracket", lower: "Lower bracket", final: "Finals" } as const;
const updateTime = new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

function OverviewMatch({ match }: { match: ResolvedMatch }) {
  const status = match.walkover || match.withdrawal ? "Walkover" : match.autoAdvance ? "Bye" : `BO${match.bestOf}`;
  return <article className="obs-overview-match" aria-label={match.label}>
    <header><span>Match {match.number}</span><span>{status}</span></header>
    {([[match.teamA, match.sourceA, match.score.a], [match.teamB, match.sourceB, match.score.b]] as const).map(([team, source, score], index) => (
      <div key={index} data-winner={Boolean(team && match.winner?.id === team.id)}>
        <span title={team?.name ?? source}>{team?.name ?? source}</span><strong>{match.autoAdvance ? "–" : score ?? "–"}</strong>
      </div>
    ))}
  </article>;
}

export function BroadcastBracketOverview({ id }: { id: string | null }) {
  const { bracket, status } = usePublishedBracket(id, null, true);
  const rounds = bracket && status === "ready" ? broadcastRounds(bracket.matches, bracket.state.format) : [];
  const sections = (Object.entries(laneNames) as Array<[keyof typeof laneNames, string]>).map(([lane, label]) => {
    const columns = rounds.filter((round) => round.lane === lane);
    return { lane, label: bracket?.state.format === "single" ? "Rounds" : label, columns,
      weight: Math.max(1, ...columns.map((round) => round.matches.length)) };
  }).filter((section) => section.columns.length);
  const totalWeight = sections.reduce((total, section) => total + section.weight, 0);

  return <main className="obs-overlay obs-overlay--bracket obs-pack-frame obs-overview" aria-label="Full tournament bracket overview">
    {status !== "ready" || !bracket || !sections.length ? <StreamSlate title="Bracket Overview" message={status === "unavailable" ? "Scores temporarily unavailable" : "Brackets coming soon"} />
      : <div className="obs-overview-board">
        <header className="obs-overview-header">
          <div><p>{bracket.broadcast?.rehearsal ? "Test tournament · " : ""}Bracket overview{bracket.checkInPending ? " · Provisional seeds" : ""}</p><h1>{bracket.state.name}</h1></div>
          <div className="obs-overview-meta">
            {bracket.champion ? <p className="obs-overview-champion">Champion <strong>{bracket.champion.name}</strong></p> : null}
            <p>Last update <time dateTime={bracket.updatedAt}>{updateTime.format(new Date(bracket.updatedAt))} SAST</time></p>
          </div>
        </header>
        <div className="obs-overview-lanes" style={{
          "--overview-rows": totalWeight,
          gridTemplateRows: sections.map(({ weight }) => `minmax(0, ${weight + 1}fr)`).join(" "),
        } as CSSProperties}>
          {sections.map(({ lane, label, columns }) => <section key={lane} className="obs-overview-lane" aria-label={label}>
            <h2>{label}</h2>
            <div className="obs-overview-rounds" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
              {columns.map((round) => <div key={round.round} className="obs-overview-round">
                <h3>{round.title}</h3>
                <div className="obs-overview-matches" style={{ gridTemplateRows: `repeat(${round.matches.length}, minmax(0, 1fr))` }}>
                  {round.matches.map((match) => <OverviewMatch key={match.id} match={match} />)}
                </div>
              </div>)}
            </div>
          </section>)}
        </div>
      </div>}
  </main>;
}
