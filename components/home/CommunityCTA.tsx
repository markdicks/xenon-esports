import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { DISCORD_INVITE_URL } from "@/lib/public-links";

export function CommunityCTA() {
  return (
    <section id="community" className="px-5 py-20 sm:px-8">
      <div className="mx-auto max-w-7xl rounded-lg border border-ion/30 bg-ion/[0.08] p-8 shadow-signal sm:p-12">
        <div className="grid gap-8 lg:grid-cols-[1fr_auto] lg:items-center">
          <div>
            <h2 className="mt-3 font-display text-3xl font-black text-white sm:text-5xl">
              Come say hello.
            </h2>
            <p className="mt-4 max-w-2xl leading-7 text-steel">
              Come for a chat, find people to play with or follow what’s coming up. If you’d like to do more, <Link href="/join" className="font-bold text-ion underline underline-offset-4">explore ways to get involved</Link>.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
            <Button href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer" variant="secondary">
              Join Discord
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
