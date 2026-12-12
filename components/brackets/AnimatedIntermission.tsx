"use client";

import { useEffect, useState } from "react";
import type { IntermissionDetails, IntermissionMatchup, IntermissionResult, IntermissionStream } from "@/lib/stream-intermission";
import { SeriesScore, Team } from "./ObsBroadcastScene";
import { useStreamCountdown } from "./useStreamCountdown";

const slideMs = 10_000;
const formatNames = { single: "Single elimination", double: "Double elimination", "rsc-six": "Six-team playoffs" };
const slideNames = { event: "Tournament", current: "Current matchup", next: "Up next", result: "Latest result", bracket: "Tournament bracket" };
type Slide = keyof typeof slideNames;
type BracketPage = NonNullable<IntermissionDetails["rotation"]>["bracket"]["pages"][number];

function MatchSlide({ title, match }: { title: string; match: IntermissionMatchup | IntermissionResult }) {
  const winner = "winner" in match ? match.winner : null;
  const map = "map" in match ? match.map : null;
  return <div className="obs-pack-stage obs-rotation-match" data-teams="true">
    <Team key={`a-${match.teams[0].logoUrl ?? match.teams[0].name}`} team={match.teams[0]} winner={winner === "a"} />
    <div className="obs-pack-center">
      <h1>{title}</h1>
      <p className="obs-pack-round">{match.label} · Best of {match.bestOf}{map ? ` · Map ${map.number} / ${map.name}` : ""}</p>
      <SeriesScore match={match} />
    </div>
    <Team key={`b-${match.teams[1].logoUrl ?? match.teams[1].name}`} team={match.teams[1]} winner={winner === "b"} />
  </div>;
}

function BracketSlide({ page }: { page: BracketPage }) {
  return <div className="obs-rotation-bracket">
    <header><p>Tournament bracket</p><h1>{page.heading}</h1></header>
    <div className="obs-rotation-games">{page.matches.map((match) => <article key={match.id} aria-label={match.label}>
      <header><span>{match.label}</span><span>{match.status ?? `BO${match.bestOf}`}</span></header>
      {(["a", "b"] as const).map((side, index) => <div key={side} data-winner={match.winner === side || undefined}>
        <strong>{match.teams[index]}</strong><span>{match.score[side] ?? "–"}</span>
      </div>)}
    </article>)}</div>
  </div>;
}

export function AnimatedIntermission({ stream }: { stream: IntermissionStream }) {
  const { details } = useStreamCountdown("intermission", stream, "animated-intermission");
  const [step, setStep] = useState(0);
  const bracket = details?.rotation?.bracket;
  const current = details?.matchup?.status === "between-maps" ? details.matchup : null;
  const next = details?.rotation?.next;
  const result = details?.result;
  const slides: Slide[] = ["event"];
  if (current) slides.push("current");
  if (next) slides.push("next");
  if (result) slides.push("result");
  if (bracket?.pages.length) slides.push("bracket");
  const count = slides.length;
  useEffect(() => {
    if (count <= 1) return;
    const timer = window.setInterval(() => setStep((previous) => previous + 1), slideMs);
    return () => window.clearInterval(timer);
  }, [count]);

  const active = slides[step % count];
  const cycle = Math.floor(step / count);
  const page = bracket?.pages.length ? bracket.pages[cycle % bracket.pages.length] : null;
  return <main className="obs-overlay obs-pack-frame obs-rotation" data-stream={stream} aria-label={`Stream ${stream} animated intermission`}>
    <header className="obs-rotation-top">
      <p>{details?.title ?? "Xenon Esports"}</p>
      <span>{details?.rehearsal ? "Rehearsal · " : ""}Stream {stream}</span>
    </header>
    <section key={`${active}-${cycle}`} className="obs-rotation-slide">
      {active === "current" && current ? <MatchSlide title={slideNames.current} match={current} />
        : active === "next" && next ? <MatchSlide title={slideNames.next} match={next} />
          : active === "result" && result ? <MatchSlide title={slideNames.result} match={result} />
            : active === "bracket" && page ? <BracketSlide page={page} />
              : <div className="obs-rotation-event">
                <p>{bracket?.provisional ? "Provisional bracket" : "Intermission"}</p>
                <h1>{bracket?.champion ? "Tournament complete" : "Back shortly"}</h1>
                {bracket?.champion ? <p className="obs-rotation-champion">Champion <strong>{bracket.champion}</strong></p>
                  : bracket ? <ul><li>{formatNames[bracket.format]}</li><li>{bracket.teamCount} teams</li><li>Best-of-{bracket.finalBestOf} final</li>
                    {bracket.completedSeries > 0 ? <li>{bracket.completedSeries} series complete</li> : null}</ul>
                    : <p className="obs-rotation-waiting">Waiting for tournament updates</p>}
              </div>}
    </section>
    <footer className="obs-rotation-bottom" aria-label="Intermission slides">
      {slides.map((slide) => <span key={slide} aria-current={slide === active ? "true" : undefined}>
        {slide === active && count > 1 ? <i key={step} style={{ animationDuration: `${slideMs}ms` }} /> : null}{slideNames[slide]}
      </span>)}
    </footer>
  </main>;
}
