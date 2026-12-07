import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { Button } from "@/components/ui/Button";
import { DISCORD_INVITE_URL } from "@/lib/public-links";
import { RecruitmentOpportunities } from "@/components/recruitment/RecruitmentOpportunities";

export const dynamic = "force-dynamic";

const paths = [
  {
    title: "Play competitively",
    description: "Tell us what you play, what experience you have and what you’re looking for in a team.",
    action: "Player interest form",
    href: "/join/interest?areas=Competitive",
  },
  {
    title: "Create or stream",
    description: "Tell us what you stream or make, or what you’d like to learn. A link to your work is welcome.",
    action: "Creator interest form",
    href: "/join/interest?areas=Streaming&areas=Content%20creation",
  },
  {
    title: "Help behind the scenes",
    description: "Interested in running events or helping keep things organised? Tell us where you’d like to help.",
    action: "Volunteer interest form",
    href: "/join/interest?areas=Community%2Fevents&areas=Operations",
  },
  {
    title: "I don't know where I fit yet",
    description: "Tell us a little about yourself and what sounds interesting. It’s fine if you haven’t picked a role.",
    action: "Introduce yourself",
    href: "/join/interest?areas=Not%20sure%20yet",
  },
];

export default function JoinPage() {
  return (
    <main className="xenon-shell min-h-screen">
      <Navbar />
      <section className="px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-7xl">
          <p className="font-display text-xs font-bold uppercase tracking-[0.34em] text-ion">Get involved</p>
          <h1 className="mt-4 max-w-4xl font-display text-5xl font-black leading-none text-white sm:text-7xl">There&apos;s a place for you at Xenon.</h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-steel">Play competitively, make content, volunteer or just hang out. Pick what sounds good to you.</p>

          <div className="mt-10 rounded-lg border border-ion/35 bg-ion/[0.08] p-6 sm:flex sm:items-center sm:justify-between sm:gap-8 sm:p-8">
            <div>
              <p className="font-display text-xs font-bold uppercase tracking-[0.22em] text-ion">Community</p>
              <h2 className="mt-2 font-display text-2xl font-black text-white">Join the Xenon community</h2>
              <p className="mt-2 text-sm leading-6 text-steel">Come chat, find people to play with or follow events. Anyone who wants to hang out can join.</p>
            </div>
            <Button href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer" className="mt-5 w-full sm:mt-0 sm:w-auto">Join Discord</Button>
          </div>

          <h2 className="mt-12 font-display text-2xl font-black text-white sm:text-3xl">Find your way in</h2>
          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {paths.map((path) => (
              <article key={path.title} className="flex flex-col rounded-lg bg-white/[0.04] p-6 ring-1 ring-white/10">
                <h3 className="font-display text-xl font-black text-white">{path.title}</h3>
                <p className="mt-3 flex-1 leading-7 text-steel">{path.description}</p>
                <Button href={path.href} variant="secondary" className="mt-5 w-full sm:w-fit">{path.action}</Button>
              </article>
            ))}
          </div>

          <RecruitmentOpportunities />

          <p className="mt-8 text-sm text-steel">Already know you want to apply for a staff role? <a href="/join/staff" className="font-bold text-ion underline-offset-4 hover:underline">Use the detailed staff application</a>.</p>
        </div>
      </section>
      <Footer />
    </main>
  );
}
