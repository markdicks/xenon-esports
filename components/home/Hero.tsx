import Image from "next/image";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { DISCORD_INVITE_URL } from "@/lib/public-links";

export function Hero({ children }: { children: ReactNode }) {
  return (
    <section className="relative px-5 pb-20 pt-20 sm:px-8 sm:pb-28 sm:pt-28">
      <div className="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-[1.08fr_0.92fr]">
        <div className="float-in">
          <p className="font-display text-xs font-bold uppercase tracking-[0.34em] text-ion">
            Xenon Esports / Returning January 2027
          </p>
          <h1 className="mt-5 max-w-5xl font-display text-5xl font-black leading-[0.95] text-white sm:text-7xl lg:text-8xl">
            XENON RETURNS <span className="text-ion">— JANUARY 2027</span>
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-steel sm:text-xl">
            Competitive teams, creators and community. Recruitment and interviews
            are underway as we prepare December events and our January 2027 return.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Button href="/join">Get involved</Button>
            <Button href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer" variant="secondary">
              Join Discord
            </Button>
          </div>
        </div>
        <aside className="relative min-w-0 overflow-hidden rounded-lg border border-white/10 bg-black" aria-labelledby="homepage-whats-on">
          <Image
            src="/branding/logoXE.webp"
            alt=""
            fill
            sizes="(min-width: 1024px) 45vw, 100vw"
            className="object-cover object-right opacity-35 grayscale"
            priority
          />
          <div className="absolute inset-0 bg-gradient-to-r from-carbon via-carbon/90 to-black/55" />
          <div className="absolute inset-0 bg-grid bg-[length:28px_28px] opacity-20" />
          <div className="pointer-events-none absolute left-5 top-5 h-14 w-14 border-l-2 border-t-2 border-ion/60" />
          <div className="pointer-events-none absolute bottom-5 right-5 h-14 w-14 border-b-2 border-r-2 border-volt/45" />
          <div className="relative flex min-h-[17rem] flex-col justify-center p-6 sm:px-9 sm:py-8">
            <h2 id="homepage-whats-on" className="mb-5 border-b border-white/10 pb-4 font-display text-sm font-black uppercase tracking-[0.23em] text-white">What&apos;s on</h2>
            <div>{children}</div>
          </div>
        </aside>
      </div>
    </section>
  );
}
