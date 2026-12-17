import Link from "next/link";
import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { PageIntro } from "@/components/layout/PageIntro";
import { Button } from "@/components/ui/Button";
import { DISCORD_INVITE_URL } from "@/lib/public-links";
import { RecruitmentOpportunities } from "@/components/recruitment/RecruitmentOpportunities";

export const dynamic = "force-dynamic";

const paths = [
  {
    title: "Play competitively",
    description: "Tell us what you play, what experience you have and what you’re looking for in a team.",
    href: "/join/interest?areas=Competitive",
  },
  {
    title: "Create or stream",
    description: "Tell us what you stream or make, or what you’d like to learn. A link to your work is welcome.",
    href: "/join/interest?areas=Streaming&areas=Content%20creation",
  },
  {
    title: "Help behind the scenes",
    description: "Interested in running events or helping keep things organised? Tell us where you’d like to help.",
    href: "/join/interest?areas=Community%2Fevents&areas=Operations",
  },
  {
    title: "I’m still deciding",
    description: "Tell us a little about yourself and what sounds interesting. It’s fine if you haven’t picked a role.",
    href: "/join/interest?areas=Not%20sure%20yet",
  },
];

export default function JoinPage() {
  return (
    <main className="xenon-shell min-h-screen">
      <Navbar />
      <PageIntro backdrop="APPLY" title="Apply to Xenon" description="Find a team, create content or help run events. Choose where you’d like to get involved." />
      <section className="px-5 py-12 sm:px-8 sm:py-16" aria-labelledby="join-paths">
        <div className="mx-auto max-w-7xl">
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,21rem)] lg:gap-16">
            <div className="min-w-0">
              <h2 id="join-paths" className="font-display text-2xl font-black text-white sm:text-3xl">Where would you like to start?</h2>
              <ul className="mt-5 divide-y divide-white/10 border-y border-white/10">
                {paths.map(({ title, description, href }) => (
                  <li key={href}>
                    <Link href={href} className="group flex items-center justify-between gap-4 px-1 py-4 transition hover:bg-white/5 sm:px-3">
                      <div>
                        <h3 className="font-display text-lg font-bold text-white group-hover:text-volt">{title}</h3>
                        <p className="mt-1 text-sm leading-6 text-steel">{description}</p>
                      </div>
                      <span aria-hidden="true" className="shrink-0 text-ion">→</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <aside aria-labelledby="join-discord" className="rounded-lg border border-white/15 bg-carbon/60 p-5 sm:p-6">
              <h2 id="join-discord" className="font-display text-xl font-bold text-white">Meet the community</h2>
              <p className="mt-2 text-sm leading-6 text-steel">Join us on Discord to chat, find people to play with and follow events.</p>
              <Button href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer" variant="secondary" className="mt-4">Join Discord</Button>
              <div className="mt-6 border-t border-white/10 pt-4">
                <Link href="/join/staff" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ion hover:underline">Detailed staff application <span aria-hidden="true">→</span></Link>
              </div>
            </aside>
          </div>

          <RecruitmentOpportunities />
        </div>
      </section>
      <Footer />
    </main>
  );
}
