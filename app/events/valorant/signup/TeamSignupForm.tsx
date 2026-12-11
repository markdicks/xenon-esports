"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { DISCORD_INVITE_URL } from "@/lib/public-links";
import { teamLogoMaxBytes, teamLogoTypes, valorantLateRequestsCloseAt, valorantStarters } from "@/lib/valorant-team-contract";

const endpoint = "/api/events/valorant/signup";
const inputClass = "mt-2 w-full rounded-md border border-white/15 bg-black/30 px-4 py-3 text-white outline-none focus:border-ion focus:ring-2 focus:ring-ion/20";
const playerSlots = Array.from({ length: valorantStarters }, (_, index) => index);
const playerPlaceholder = "Name#TAG or Tracker link";

function readLogo(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("The logo could not be read. Choose the file again."));
    reader.readAsDataURL(file);
  });
}

async function getSignupLogo(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || !file.size) return null;
  if (file.size > teamLogoMaxBytes || !teamLogoTypes.some((type) => type === file.type)) {
    throw new Error("Choose a PNG, JPEG or WebP logo up to 512 KB.");
  }
  return { type: file.type, base64: await readLogo(file) };
}

type SignupDetails = {
  reference: string; name: string; revision: string; entryType: "solo" | "team"; contactNote: string;
  hasLogo: boolean; players: Array<{ riotId: string; trackerUrl: string | null; substitute: boolean }>;
};
function SignupDetailsEditor({ proof, refresh, initialReference }: { proof?: string | null; refresh: () => Promise<void>; initialReference?: string }) {
  const [details, setDetails] = useState<SignupDetails | null>(null);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!proof || working) return;
    const form = new FormData(event.currentTarget);
    setMessage("");
    setWorking(true);
    try {
      const payload = details ? { action: "save", reference: details.reference, revision: details.revision,
        contactNote: String(form.get("note") || ""), trackers: details.players.map((_, index) => String(form.get(`tracker${index}`) || "")),
        logo: await getSignupLogo(form.get("logo")) } : { action: "load", reference: String(form.get("reference") || "").trim().toUpperCase() };
      const response = await fetch(`${endpoint}/details`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, proof }) });
      const result = await response.json();
      if (!response.ok || !result.details) {
        if (response.status === 403) void refresh();
        throw new Error(result.error || "Optional details could not be loaded.");
      }
      setDetails(result.details);
      if (details) setMessage("Optional details saved to your existing signup.");
    } catch (error) {
      setMessage(error instanceof Error && !(error instanceof SyntaxError || error instanceof TypeError) ? error.message : "Could not confirm the change. Try again.");
    } finally {
      setWorking(false);
    }
  }
  return <details className="mt-8 border-t border-white/10 pt-6">
    <summary className="cursor-pointer font-semibold text-white">Update optional details on an existing signup</summary>
    <p className="mt-3 text-sm text-steel">Use the signup reference and the same browser that registered. You can add Tracker links, a team logo, or a note for organisers.</p>
    {details ? <p className="mt-3 font-semibold text-white">{details.name} · {details.reference}</p> : null}
    <form key={details?.revision || "load"} onSubmit={submit}>
      <fieldset disabled={!proof || working} className="mt-4 grid gap-4">
        {details ? <>
          {details.players.map((player, index) => <label key={player.riotId} className="text-sm text-white">
            {player.riotId}{player.substitute ? " (substitute)" : ""} Tracker link
            <input name={`tracker${index}`} className={inputClass} maxLength={400} defaultValue={player.trackerUrl || ""} />
          </label>)}
          {details.entryType === "team" ? <label className="text-sm text-white">Broadcast logo {details.hasLogo ? "(a logo is already saved)" : "(optional)"}
            <input name="logo" className={inputClass} type="file" accept={teamLogoTypes.join(",")} />
          </label> : null}
          <label className="text-sm text-white">Note for organisers (optional)
            <textarea name="note" className={inputClass} maxLength={350} defaultValue={details.contactNote} />
          </label>
        </> : <label className="text-sm text-white">Signup reference
          <input name="reference" className={inputClass} defaultValue={initialReference} placeholder="XEN-VAL-…" required maxLength={20} />
        </label>}
        <button type="submit" className="community-submit">{working ? "Working…" : details ? "Save optional details" : "Find my signup"}</button>
      </fieldset>
    </form>
    {details ? <button type="button" className="community-text-action mt-3" disabled={working} onClick={() => { setDetails(null); setMessage(""); }}>Use another signup reference</button> : null}
    {message ? <p className="mt-3 text-sm text-white" role="status">{message}</p> : null}
  </details>;
}

async function loadSignupSession(signal?: AbortSignal) {
  try {
    const response = await fetch(endpoint, { cache: "no-store", signal });
    const data = await response.json();
    if (!response.ok || data.available !== true) throw new Error("Signup unavailable");
    return { available: true, open: data.open === true, lateRequestOpen: data.lateRequestOpen === true, proof: typeof data.proof === "string" ? data.proof : null };
  } catch {
    return { available: false, open: false, lateRequestOpen: false, proof: null };
  }
}

export function TeamSignupForm() {
  const [session, setSession] = useState<Awaited<ReturnType<typeof loadSignupSession>> | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [invite, setInvite] = useState(false);
  const [copied, setCopied] = useState(false);
  const [entryType, setEntryType] = useState<"solo" | "team">("team");
  const [starterCount, setStarterCount] = useState(valorantStarters);
  const [captainIndex, setCaptainIndex] = useState("");
  const [receipt, setReceipt] = useState<{ reference: string; name: string; seeded: boolean; hasSubstitute: boolean; requestStatus?: "pending" | "approved" | "declined" } | null>(null);
  const buttonLock = useRef(false);
  const lastRequest = useRef<{ body: string; id: string } | null>(null);
  const inviteField = useRef<HTMLInputElement>(null);
  const notice = useRef<HTMLDivElement>(null);
  const late = session?.lateRequestOpen === true;
  const canSubmit = session?.open || late;

  async function refresh() {
    setSession(await loadSignupSession());
  }

  useEffect(() => {
    const request = new AbortController();
    void loadSignupSession(request.signal).then((value) => {
      if (!request.signal.aborted) setSession(value);
    });
    return () => request.abort();
  }, []);

  useEffect(() => {
    if (error || receipt) notice.current?.focus();
  }, [error, receipt]);

  useEffect(() => {
    if (!late) return;
    const remaining = Date.parse(valorantLateRequestsCloseAt) - Date.now();
    if (remaining <= 0 || remaining > 24 * 60 * 60 * 1_000) return;
    const request = new AbortController();
    const timer = setTimeout(() => void loadSignupSession(request.signal).then((value) => {
      if (!request.signal.aborted) setSession(value);
    }), remaining + 1_000);
    return () => { clearTimeout(timer); request.abort(); };
  }, [late]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || !session?.proof || buttonLock.current) return;
    const form = new FormData(event.currentTarget);
    buttonLock.current = true;
    setPending(true);
    setError("");
    setInvite(false);
    setCopied(false);
    try {
      const logo = await getSignupLogo(form.get("logo"));
      const solo = entryType === "solo";
      const substitute = String(form.get("substitute") || "").trim();
      const payload = {
        entryType,
        teamName: String(form.get("teamName") || "").trim(),
        players: playerSlots.slice(0, solo ? 1 : starterCount).map((index) => String(form.get(`player${index}`) || "").trim()),
        substitute: substitute || null,
        captainIndex: solo ? 0 : Number(captainIndex),
        captainDiscord: String(form.get("captainDiscord") || "").trim(),
        website: String(form.get("website") || ""),
        logo,
      };
      const body = JSON.stringify(payload);
      if (lastRequest.current?.body !== body) lastRequest.current = { body, id: crypto.randomUUID() };
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, requestId: lastRequest.current.id, proof: session.proof }),
      });
      const data = await response.json();
      if (!response.ok || data.success !== true) {
        if (data.code === "CAPTAIN_NOT_IN_DISCORD") setInvite(true);
        if (response.status === 403 || response.status === 409) void refresh();
        throw new Error(data.error || "We couldn’t confirm your signup. Your answers are still here. Try again.");
      }
      setReceipt({ reference: data.reference, name: payload.teamName, seeded: data.seeded === true, hasSubstitute: data.hasSubstitute === true, requestStatus: data.requestStatus });
    } catch (failure) {
      setError(failure instanceof Error && !(failure instanceof TypeError || failure instanceof SyntaxError)
        ? failure.message : "We couldn’t confirm your signup. Your answers are still here. Try again.");
    } finally {
      buttonLock.current = false;
      setPending(false);
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(DISCORD_INVITE_URL);
      setCopied(true);
    } catch {
      inviteField.current?.focus();
      inviteField.current?.select();
    }
  }

  const solo = entryType === "solo";
  function changeStarterCount(count: number) {
    setStarterCount(count);
    if (Number(captainIndex) >= count) setCaptainIndex("");
  }

  return <div className="mt-8">
    {receipt ? <div ref={notice} tabIndex={-1} role="status" className="community-notice">
      <h2 className="font-display text-2xl font-black text-white">{receipt.requestStatus === "pending" ? "Late request received."
        : receipt.requestStatus === "declined" ? "Late request declined."
        : receipt.name ? `${receipt.name} is registered.` : "Your solo signup is registered."}</h2>
      <p className="mt-2">Keep reference <strong className="text-white">{receipt.reference}</strong>. {receipt.requestStatus === "pending"
        ? "Your request is awaiting organiser approval. A tournament spot is only confirmed after review."
        : receipt.requestStatus === "declined" ? "Contact the organisers in Discord if you have questions."
        : receipt.seeded ? "Your team is in the bracket. Organisers will share match details with your captain in Discord."
        : "Organisers can contact you in Discord to help fill a team. Teams enter the bracket once they have five starters."}</p>
      {(late && receipt.requestStatus === "pending") || (session?.open && (!receipt.hasSubstitute || !receipt.seeded)) ? <button type="button" onClick={() => setReceipt(null)} className="community-text-action mt-3">
        {late ? "Update late request" : receipt.seeded ? "Add a substitute" : "Update signup"}
      </button> : null}
    </div> : null}
    <div hidden={Boolean(receipt)}>
    {session && !session.available ? <div className="community-notice" role="status">
      Team signup is temporarily unavailable. <button type="button" onClick={() => void refresh()} className="community-text-action">Try again</button>
    </div> : null}
    {session?.available && !canSubmit ? <p className="community-notice" role="status">The signup window is closed.</p> : null}
    <form method="post" onSubmit={submit}>
      <fieldset disabled={!canSubmit || !session?.proof || pending} className="grid gap-6 border-t border-white/10 pt-6">
        <legend className="sr-only">Valorant tournament signup</legend>
        <input name="website" className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />
        <fieldset className="grid gap-2">
          <legend className="text-sm font-semibold text-white">{late ? "Who is the request for?" : "How are you signing up?"}</legend>
          <div className="mt-2 flex flex-wrap gap-5 text-sm text-white">
            <label className="inline-flex items-center gap-2"><input type="radio" name="entryType" value="team" checked={!solo} onChange={() => setEntryType("team")} className="accent-cyan-300" /> {late ? "A team" : "Register a team"}</label>
            <label className="inline-flex items-center gap-2"><input type="radio" name="entryType" value="solo" checked={solo} onChange={() => setEntryType("solo")} className="accent-cyan-300" /> {late ? "A solo player" : "Sign up solo"}</label>
          </div>
        </fieldset>
        {!solo ? <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold text-white">Team name<input name="teamName" required maxLength={80} className={inputClass} /></label>
          <label className="text-sm font-semibold text-white">How many starters are you registering?
            <select name="starterCount" value={starterCount} onChange={(event) => changeStarterCount(Number(event.target.value))} className={`${inputClass} bg-[#14181d]`}>
              {playerSlots.map((index) => <option key={index} value={index + 1}>{index + 1}</option>)}
            </select>
          </label>
        </div> : null}
        <div>
          {!solo ? <h2 className="font-display text-xl font-bold text-white">Starting roster</h2> : null}
          <p className="mt-2 text-sm leading-6 text-steel">{solo ? "Enter your Riot ID or Valorant Tracker profile. Organisers can help find a team for you."
            : "Enter a Riot ID (Name#TAG) or a Valorant Tracker profile link for each starter. You can sign up with fewer than five."}</p>
          <div className="mt-4 grid gap-4">
            {playerSlots.slice(0, solo ? 1 : starterCount).map((index) => <label key={index} className="text-sm font-semibold text-white">
              {solo ? "Your Riot ID or Tracker link" : `Player ${index + 1}`}<input name={`player${index}`} required maxLength={400} spellCheck={false} placeholder={playerPlaceholder} className={inputClass} />
            </label>)}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {!solo ? <label className="text-sm font-semibold text-white">Team captain
            <select name="captainIndex" required value={captainIndex} onChange={(event) => setCaptainIndex(event.target.value)} className={`${inputClass} bg-[#14181d]`}>
              <option value="" disabled>Select a player</option>
              {playerSlots.slice(0, starterCount).map((index) => <option key={index} value={index}>Player {index + 1}</option>)}
            </select>
          </label> : null}
          <label className="text-sm font-semibold text-white">{solo ? "Your Discord username or ID" : "Captain’s Discord username or ID"}
            <input name="captainDiscord" required maxLength={32} spellCheck={false} className={inputClass} />
          </label>
        </div>
        {!solo ? <>
          <label className="text-sm font-semibold text-white">Substitute <span className="font-normal text-steel">(optional)</span>
            <input name="substitute" maxLength={400} spellCheck={false} placeholder={playerPlaceholder} className={inputClass} />
          </label>
          <label className="text-sm font-semibold text-white">Team logo <span className="font-normal text-steel">(optional)</span>
            <input name="logo" type="file" accept={teamLogoTypes.join(",")} className={inputClass} />
            <span className="mt-2 block font-normal text-steel">For the broadcast. PNG, JPEG or WebP up to 512 KB.</span>
          </label>
        </> : null}
        <p className="text-sm leading-6 text-steel">{solo ? "Your Riot ID and Discord are available to event organisers."
          : "Make sure your players agree to be entered. The roster and captain’s Discord are available to event organisers."} You or your captain must be in Xenon Discord.</p>
        <p className="text-sm leading-6 text-steel">{late ? "Organisers review all late requests. Use the original browser and Discord account to update a pending request." : "Updating a signup? Use the original browser and Discord account to add starters or a substitute."}</p>
        <button type="submit" className="community-submit">{pending ? "Checking Discord and submitting…" : !session ? "Loading signup…" : late ? "Send late request" : solo ? "Sign up solo" : "Save team signup"}</button>
      </fieldset>
      {error ? <div ref={notice} tabIndex={-1} className="mt-4" role="alert">
        <p className="community-error">{error}</p>
        {invite ? <div className="community-notice mt-3">
          <label className="block text-sm font-semibold text-white">Xenon Discord invite
            <input ref={inviteField} className={inputClass} readOnly value={DISCORD_INVITE_URL} />
          </label>
          <div className="mt-3 flex flex-wrap gap-5">
            <button type="button" className="community-text-action" onClick={() => void copyInvite()}>{copied ? "Invite copied" : "Copy invite link"}</button>
            <a href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer" className="community-text-action">Open Discord invite</a>
          </div>
        </div> : null}
      </div> : null}
    </form>
    </div>
    <SignupDetailsEditor proof={session?.proof} refresh={refresh} initialReference={receipt?.reference} />
  </div>;
}
