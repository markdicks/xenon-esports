"use client";

import { otherIntermissionStream, type IntermissionStream } from "@/lib/stream-intermission";
import { SeriesScore, Team } from "./ObsBroadcastScene";
import { formatCountdown, useStreamCountdown } from "./useStreamCountdown";

const sast = new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function StreamLineup({ stream }: { stream: IntermissionStream }) {
  const { details, startsAt, seconds } = useStreamCountdown("intermission", stream, "stream-lineup");
  const current = details?.matchup;
  const other = details?.lineup?.other;
  const next = details?.lineup?.next;
  return <main className="obs-overlay obs-pack-frame obs-lineup" data-stream={stream} aria-label={`Stream ${stream} ongoing and next` }>
    <header className="obs-lineup-top"><p>{details?.title ?? "Xenon Esports"}</p><strong>{details?.rehearsal ? "Rehearsal · " : ""}Stream {stream}</strong></header>
    <div className="obs-lineup-panels">
      <section className="obs-lineup-current" aria-labelledby="lineup-current">
        <h1 id="lineup-current">Ongoing game on Stream {stream}</h1>
        {current ? <>
          <p>{current.label} · Best of {current.bestOf}{current.map ? ` · Map ${current.map.number}: ${current.map.name}` : ""}</p>
          <div className="obs-lineup-match">
            <Team key={`a-${current.teams[0].logoUrl ?? current.teams[0].name}`} team={current.teams[0]} />
            <div className="obs-lineup-score"><SeriesScore match={current} /><span>Series score</span></div>
            <Team key={`b-${current.teams[1].logoUrl ?? current.teams[1].name}`} team={current.teams[1]} />
          </div>
          {current.status === "next" ? <p>Featured matchup</p> : null}
        </> : <p>{details ? "No match underway" : "Waiting for tournament updates"}</p>}
      </section>
      <section className="obs-lineup-next" aria-labelledby="lineup-next">
        <h2 id="lineup-next">Up next</h2>
        {next ? <>
          <h3>{next.label}</h3>
          <p className="obs-lineup-next-teams">{next.teams[0]} <span>vs</span> {next.teams[1]}</p>
          <p>Best of {next.bestOf}</p>
          <div className="obs-lineup-time">
            {startsAt ? <p>{next.estimated ? "Estimated start" : "Scheduled start"} · <time dateTime={startsAt}>{sast.format(new Date(startsAt))} SAST</time></p>
              : <p>Start time to be confirmed</p>}
            {seconds !== null && seconds > 0 ? <strong role="timer" aria-label="Countdown to next match">{formatCountdown(seconds)}</strong>
              : seconds === 0 ? <p>Awaiting match start</p> : null}
          </div>
        </> : <p>{details ? "No upcoming match scheduled" : "Waiting for schedule"}</p>}
        {other ? <aside className="obs-lineup-other" aria-label={`On Stream ${otherIntermissionStream(stream)}`}>
          <p>On Stream {otherIntermissionStream(stream)} · {other.label}</p>
          <div><strong>{other.teams[0].name}</strong><SeriesScore match={other} /><strong>{other.teams[1].name}</strong></div>
        </aside> : null}
      </section>
    </div>
  </main>;
}
