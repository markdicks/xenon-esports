"use client";

import { useEffect, useRef, useState } from "react";

export function CopyObsLink({ href, label }: { href: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const [manualUrl, setManualUrl] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!manualUrl) return;
    input.current?.focus();
    input.current?.select();
  }, [manualUrl]);

  async function copy() {
    const url = new URL(href, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setManualUrl("");
    } catch {
      if (manualUrl === url) input.current?.select();
      else setManualUrl(url);
      setCopied(false);
    }
  }

  return <>
    <button type="button" onClick={copy} aria-label={`Copy ${label} URL`} className="obs-pack-copy min-h-11 cursor-pointer border border-white/20 px-3 font-bold hover:border-white">{copied ? "Copied" : "Copy URL"}</button>
    <span className="sr-only" role="status">{copied ? `${label} URL copied.` : manualUrl ? "Copy the selected URL." : ""}</span>
    {manualUrl ? <input ref={input} aria-label={`${label} URL`} readOnly value={manualUrl} className="order-last w-full border border-white/20 bg-black px-2 py-2 text-white" /> : null}
  </>;
}
