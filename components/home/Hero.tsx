import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { DISCORD_INVITE_URL } from "@/lib/public-links";

export function Hero({ children }: { children: ReactNode }) {
  return (
    <section className="relative px-5 pb-20 pt-20 sm:px-8 sm:pb-28 sm:pt-28">
      <div className="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-[1.08fr_0.92fr]">
        <div className="float-in">
          <p className="font-display text-xs font-bold uppercase tracking-[0.34em] text-ion">
            Xenon Esports
          </p>
          <h1 className="mt-5 max-w-5xl font-display text-5xl font-black leading-[0.98] text-white sm:text-6xl lg:text-7xl">
            Play. Create. <span className="text-ion">Belong.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-steel sm:text-xl">
            We’re an esports organisation for competitive players, creators and anyone who loves games.
            Our return is in January 2027, and you can get involved today.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Button href="/join" aria-describedby="homepage-join-help">Get involved</Button>
            <Button href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer" variant="secondary" aria-describedby="homepage-join-help">
              Join Discord
            </Button>
          </div>
          <p id="homepage-join-help" className="mt-4 max-w-lg text-sm leading-6 text-steel">
            Explore ways to play, create or help. Join Discord to chat and meet the community.
          </p>
        </div>
        <aside className="relative min-w-0 overflow-hidden rounded-lg border border-ion/25 bg-gradient-to-br from-[#132e2b] via-[#101f21] to-carbon" aria-labelledby="homepage-whats-on">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-grid bg-[length:32px_32px] opacity-25" />
          <div className="relative flex min-h-[17rem] flex-col justify-center p-6 sm:px-9 sm:py-8">
            <h2 id="homepage-whats-on" className="mb-5 border-b border-white/10 pb-4 font-display text-sm font-black uppercase tracking-[0.23em] text-white">What&apos;s on</h2>
            <div>{children}</div>
          </div>
        </aside>
      </div>
    </section>
  );
}
