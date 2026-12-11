import Image from "next/image";
import type { ReactNode } from "react";

export function StreamSlate({ title, message, stacked = false, children }: { title: string; message: string; stacked?: boolean; children?: ReactNode }) {
  return <section className={`obs-slate${stacked ? " obs-slate--stacked" : ""}`}>
    <p className="obs-slate-brand">Xenon Esports</p>
    <div className="obs-slate-copy">
      <h1>{stacked ? <>Starting<br /><em>Soon</em></> : title}</h1>
      {children ?? <p>{message}</p>}
    </div>
    <div className="obs-slate-art" aria-hidden="true">
      <Image alt="" src="/branding/socials-banner.webp" width={2172} height={724} preload unoptimized />
    </div>
  </section>;
}
