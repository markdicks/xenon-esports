"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { valorantAgents, vetoAction, type CaptainPanel } from "@/lib/tournament-veto";

type Step = import("zod").infer<typeof vetoAction>;
const read: Step = { action: "read" };
const phaseTitle = { ready: "Confirm your team is active", ban: "Ban one map", rank: "Rank two maps", agents: "Ban two agents", complete: "Veto complete", playing: "Match in progress", canceled: "Veto closed" };

function MapSelect({ label, name, options }: { label: string; name: string; options: readonly string[] }) {
  return <label className="veto-field">{label}<select name={name} defaultValue="" required><option value="" disabled>Choose an option</option>{options.map((option) => <option key={option}>{option}</option>)}</select></label>;
}

function LobbyCode({ code }: { code: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setFeedback("Lobby code copied.");
    } catch {
      input.current?.focus();
      input.current?.select();
      setFeedback("Copy the selected lobby code.");
    }
  }

  return <div className="veto-lobby">
    <p>Use this code to join the lobby in VALORANT.</p>
    <div className="veto-lobby-controls">
      <label className="veto-field">Lobby code<input ref={input} value={code} readOnly spellCheck={false} /></label>
      <button type="button" onClick={() => void copy()}>Copy lobby code</button>
    </div>
    <span role="status">{feedback}</span>
  </div>;
}

async function call(token: string, step: Step, signal?: AbortSignal) {
  if (!token) throw new Error("Open the private match link sent to your captain in Discord.");
  const response = await fetch("/api/match-veto", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, step }), signal, cache: "no-store", credentials: "omit" });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || "The match room could not load."), { status: response.status });
  return result as CaptainPanel;
}

export function CaptainVeto() {
  const token = useRef("");
  const writing = useRef(false);
  const version = useRef(0);
  const [panel, setPanel] = useState<CaptainPanel | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    token.current = location.hash.slice(1);
    let pending = false;
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden || writing.current || pending) return;
      pending = true;
      const requestVersion = version.current;
      try {
        const next = await call(token.current, read, AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]));
        if (!controller.signal.aborted && version.current === requestVersion) setPanel(next);
      } catch (failure) {
        if (!controller.signal.aborted && version.current === requestVersion) {
          if ((failure as { status?: number }).status === 404) setPanel(null);
          setError(failure instanceof Error ? failure.message : "Could not load the match room.");
        }
      } finally { pending = false; }
    }
    void refresh();
    const timer = setInterval(refresh, 2500);
    document.addEventListener("visibilitychange", refresh);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, []);

  async function change(step: Step) {
    if (writing.current) return;
    writing.current = true; version.current++; setBusy(true); setError("");
    try { setPanel(await call(token.current, step, AbortSignal.timeout(8000))); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Could not submit your choice. Check your selection and try again."); }
    finally { writing.current = false; setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!panel) return;
    const fields = new FormData(event.currentTarget);
    const phase = panel.match.phase;
    const step = phase === "ban" ? { action: "ban", map: fields.get("first") }
      : phase === "rank" ? { action: "rank", maps: [fields.get("first"), fields.get("second")], agentVote: fields.get("agentVote") === "yes" }
      : { action: "agents", agents: [fields.get("first"), fields.get("second")] };
    const result = vetoAction.safeParse(step);
    if (!result.success) { setError(result.error.issues[0]?.message || "Complete your choices before submitting."); return; }
    void change(result.data);
  }

  if (!panel) return <section className="veto-room"><p className="veto-brand">Xenon Esports</p><h1>Captain match room</h1><p role="status">{error || "Opening your match…"}</p></section>;
  const { match, side, availableMaps, lobbyCode, rehearsal, finished } = panel;
  const { phase, sides } = match;
  const own = sides[side];
  const answered = phase === "ready" ? own.ready : phase === "ban" ? own.banned : phase === "rank" ? own.ranked : phase === "agents" ? own.agentsSubmitted : true;
  const vetoDone = phase === "complete" || phase === "playing";
  return <section className="veto-room">
    <p className="veto-brand">Xenon Esports · {rehearsal ? "Test tournament" : "VALORANT match room"}</p>
    <h1>{match.label}</h1><p className="veto-body">Best of {match.bestOf} · You’re representing <strong>{own.name}</strong></p>
    <section className="veto-stage" aria-labelledby="veto-stage-title">
      <h2 id="veto-stage-title">{finished ? "Result recorded" : vetoDone && lobbyCode ? "Join the lobby" : phaseTitle[phase]}</h2>
      {error ? <p className="veto-error" role="alert">{error}</p> : null}
      {finished ? <p>Thanks for playing. The result is on the tournament bracket.</p> : null}
      {!finished && !answered && phase === "ready" ? <button disabled={busy} onClick={() => void change({ action: "ready" })}>Confirm active</button> : null}
      {!finished && !vetoDone && answered && phase !== "canceled" ? <p role="status">Your response is saved. Waiting for the other captain.</p> : null}
      {!finished && !answered && (phase === "ban" || phase === "rank" || phase === "agents") ? <form onSubmit={submit} key={phase}>
        <fieldset disabled={busy}>
          <MapSelect label={phase === "ban" ? "Map to ban" : phase === "rank" ? "First-choice map" : "First agent to ban"} name="first" options={phase === "agents" ? valorantAgents : availableMaps} />
          {phase !== "ban" ? <MapSelect label={phase === "rank" ? "Second-choice map" : "Second agent to ban"} name="second" options={phase === "agents" ? valorantAgents : availableMaps} /> : null}
          {phase === "rank" ? <label className="veto-field">Vote for agent bans<select name="agentVote" defaultValue="" required><option value="" disabled>Choose your vote</option><option value="yes">Yes, opt in</option><option value="no">No, play without agent bans</option></select><small>Both captains must opt in. Each team then bans two agents for both teams for this match.</small></label> : null}
          <button type="submit">{busy ? "Saving…" : phase === "ban" ? "Lock map ban" : phase === "rank" ? "Lock preferences and vote" : "Lock agent bans"}</button>
        </fieldset>
      </form> : null}
      {vetoDone && !finished ? lobbyCode ? <LobbyCode key={lobbyCode} code={lobbyCode} /> : <p role="status">Waiting for the organiser to save the lobby code. It will appear here automatically.</p> : null}
    </section>
    <div className="veto-teams">{sides.map((team, index) => <article key={index}><strong>{team.name}</strong><span>{team.ready ? "Active" : "Waiting for captain"}</span></article>)}</div>
    {sides.some((team) => team.ban) ? <section className="veto-summary"><h2>Veto review</h2>
      <div className="veto-teams">{sides.map((team) => <article key={team.name}><strong>{team.name}</strong>
        <span>Map banned · {team.ban}</span>{team.picks ? <span>Preferences · {team.picks.join(" → ")}</span> : null}
        {team.agents ? <span>Agent bans · {team.agents.join(", ")}</span> : null}</article>)}</div>
      {match.maps.length ? <p>Map order · <strong>{match.maps.join(" → ")}</strong></p> : null}
      {match.agentBanEnabled === false ? <p>Standard agent selection in-game.</p> : null}
    </section> : null}
  </section>;
}
