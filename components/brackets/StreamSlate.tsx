import Image from "next/image";

export function StreamSlate({ title, message }: { title: string; message: string }) {
  return <section className="obs-slate">
    <p className="obs-slate-brand">Xenon Esports</p>
    <div className="obs-slate-copy">
      <h1>{title}</h1>
      <p>{message}</p>
    </div>
    <div className="obs-slate-art" aria-hidden="true">
      <Image alt="" src="/branding/socials-banner.webp" width={2172} height={724} preload unoptimized />
    </div>
  </section>;
}
