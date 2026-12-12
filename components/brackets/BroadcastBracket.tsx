"use client";

import { useEffect, useMemo, useState } from "react";
import { broadcastPages } from "@/lib/bracket-broadcast";
import type { ResolvedMatch } from "@/lib/bracket-contract";
import type { VetoSummary } from "@/lib/tournament-veto";
import { usePublishedBracket } from "./usePublishedBracket";
import { StreamSlate } from "./StreamSlate";

function MatchCard({ match }: { match: ResolvedMatch }) {
  return <article className="obs-match" aria-label={match.label}>
    <header><span>{match.label}</span><span>BO{match.bestOf}</span></header>
    <div className="obs-entrants">
      {([["a", match.teamA, match.sourceA], ["b", match.teamB, match.sourceB]] as const).map(([side, team, source]) =>
        <div key={side} className={team && match.winner?.id === team.id ? "obs-winner" : undefined}>
          <span>{team?.name || source}</span><strong>{match.autoAdvance ? "–" : match.score[side] ?? "–"}</strong>
        </div>)}
    </div>
    <footer>{match.autoAdvance ? match.walkover || match.withdrawal ? match.winner ? "Walkover" : "No eligible entrant" : "Bye · advances" : match.complete ? "Final result" : match.ready ?
      match.score.a !== null || match.score.b !== null ? "In progress" : "Ready" : "Awaiting entrants"}</footer>
  </article>;
}

const vetoHeadlines = { ready: "Match starting soon", ban: "Map bans", rank: "Map preferences", agents: "Agent bans",
  sides: "Choosing starting sides", complete: "Veto complete", playing: "Match underway", canceled: "Veto closed" };

function BroadcastVeto({ match, rehearsal }: { match: VetoSummary; rehearsal: boolean }) {
  return <section className="obs-board obs-veto" aria-label="Match veto preview">
    <header className="obs-board-header"><div><p>{rehearsal ? "TEST TOURNAMENT" : "Xenon Esports · VALORANT"} · {match.label}</p><h1>{vetoHeadlines[match.phase]}</h1></div><span className="obs-page-count">BEST OF {match.bestOf}</span></header>
    <div className="obs-matches">{match.sides.map((team) => <article key={team.name} className="obs-match">
      <header><strong>{team.name}</strong><span>{team.ready ? "Active" : "Link sent"}</span></header>
      {match.phase !== "ready" ? <p>Map ban <strong>{team.ban || (team.banned ? "Locked" : "Choosing")}</strong></p> : null}
      {team.picks ? <p>Preferences <strong>{team.picks.join(" → ")}</strong></p> : match.phase === "rank" && team.ranked ? <p>Preferences locked</p> : null}
      {team.agents ? <p>Agent bans <strong>{team.agents.join(" · ")}</strong></p> : match.phase === "agents" && team.agentsSubmitted ? <p>Agent bans locked</p> : null}
    </article>)}</div>
    {match.maps.length ? <div className="obs-veto-maps"><span>Map order</span><ol>{match.maps.map((name, index) => {
      const sides = match.mapOrder?.[index];
      return <li key={name}>{name}{sides?.attack ? <small>{sides.attack} ATK · {sides.defend} DEF</small> : null}</li>;
    })}</ol>
      {match.agentBanEnabled === false ? <span>Standard agent selection</span> : match.agentBanEnabled ? <span>Agent bans enabled</span> : null}</div> : null}
  </section>;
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
  const broadcast = bracket?.broadcast;
  const previous = broadcast?.previous;
  return <main className="obs-overlay obs-overlay--bracket obs-pack-frame" aria-label="Xenon Esports tournament bracket overlay">
    {status !== "ready" || !bracket || !page ? <StreamSlate title="Bracket" message={status === "unavailable" ? "Scores temporarily unavailable" : "Brackets coming soon"} />
      : broadcast?.current ? <BroadcastVeto match={broadcast.current} rehearsal={broadcast.rehearsal} /> : <section className="obs-board">
      <header className="obs-board-header"><div><p>{broadcast?.rehearsal ? "TEST TOURNAMENT" : "Xenon Esports"} · {bracket.checkInPending ? "Provisional seeds · Check-in" : page.heading}</p><h1>{bracket.state.name}</h1></div>
        <div className="obs-board-meta">
          {previous ? <div className="obs-previous"><span>Previous match</span><strong>{previous.teams[0]} {previous.score.a ?? "–"} : {previous.score.b ?? "–"} {previous.teams[1]}</strong>
            {previous.map ? <span>{previous.map.name} · {previous.map.a} : {previous.map.b}</span> : null}</div> : null}
          {count > 1 ? <span className="obs-page-count">Page {index % count + 1} of {count}</span> : null}
        </div></header>
      <div className="obs-matches" data-count={page.matches.length}>{page.matches.map((match) => <MatchCard key={match.id} match={match} />)}</div>
      {bracket.champion ? <p className="obs-champion">Champion <strong>{bracket.champion.name}</strong></p> : null}
    </section>}
  </main>;
}
