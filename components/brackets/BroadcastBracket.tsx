"use client";

import { useEffect, useMemo, useState } from "react";
import { broadcastPages } from "@/lib/bracket-broadcast";
import type { ResolvedMatch } from "@/lib/bracket-contract";
import { usePublishedBracket } from "./usePublishedBracket";

function MatchCard({ match }: { match: ResolvedMatch }) {
  return <article className="obs-match" aria-label={match.label}>
    <header><span>{match.label}</span><span>BO{match.bestOf}</span></header>
    <div className="obs-entrants">
      {([["a", match.teamA, match.sourceA], ["b", match.teamB, match.sourceB]] as const).map(([side, team, source]) =>
        <div key={side} className={team && match.winner?.id === team.id ? "obs-winner" : undefined}>
          <span>{team?.name || source}</span><strong>{match.autoAdvance ? "–" : match.score[side] ?? "–"}</strong>
        </div>)}
    </div>
    <footer>{match.autoAdvance ? match.withdrawal ? match.winner ? "Walkover" : "No eligible entrant" : "Bye · advances" : match.complete ? "Final result" : match.ready ?
      match.score.a !== null || match.score.b !== null ? "In progress" : "Ready" : "Awaiting entrants"}</footer>
  </article>;
}

export function BroadcastBracket({ id }: { id: string | null }) {
  const { bracket, status } = usePublishedBracket(id);
  const pages = useMemo(() => bracket ? broadcastPages(bracket.matches, bracket.state.format) : [], [bracket]);
  const [index, setIndex] = useState(0);
  const count = pages.length;
  useEffect(() => {
    if (count < 2 || status !== "ready") return;
    const timer = setInterval(() => { setIndex((current) => (current + 1) % count); }, 12000);
    return () => clearInterval(timer);
  }, [count, status]);
  const page = count ? pages[index % count] : null;
  return <main className="obs-overlay" aria-label="Xenon Esports tournament bracket overlay">
    {status !== "ready" || !bracket || !page ? <section className="obs-waiting" role="status">
      <p>Xenon Esports · Tournament bracket</p>
      <h1>{status === "unavailable" ? "Scores temporarily unavailable" : "Brackets coming soon"}</h1>
    </section> : <section className="obs-board">
      <header className="obs-board-header"><div><p>Xenon Esports · {page.heading}</p><h1>{bracket.state.name}</h1></div>
        {count > 1 ? <span className="obs-page-count">Page {index % count + 1} of {count}</span> : null}</header>
      <div className="obs-matches">{page.matches.map((match) => <MatchCard key={match.id} match={match} />)}</div>
      {bracket.champion ? <p className="obs-champion">Champion <strong>{bracket.champion.name}</strong></p> : null}
    </section>}
  </main>;
}
