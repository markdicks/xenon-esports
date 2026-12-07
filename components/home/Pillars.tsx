import Link from "next/link";
import { Suspense } from "react";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { getStaffRoles } from "@/lib/discord-roster";

const pillars = [
  {
    title: "Play competitively",
    description:
      "We’re bringing players together, getting to know how they play and building our competitive teams.",
  },
  {
    title: "Make something",
    description:
      "Stream, cast, edit or tell stories about the games and people you enjoy following.",
  },
  {
    title: "Find your people",
    description:
      "Join other gamers for a chat, an event or a game together.",
  },
];

async function LeadershipStatus() {
  const roles = await getStaffRoles();
  if (roles.some(({ status }) => status === "unavailable")) return null;
  const assigned = roles.filter(({ holders }) => holders.length > 0).length;
  return <span className="text-sm text-steel">{assigned} of {roles.length} leadership roles filled</span>;
}

export function Pillars() {
  return (
    <section id="pillars" className="px-5 py-20 sm:px-8">
      <div className="mx-auto max-w-7xl">
        <SectionHeading
          eyebrow="Xenon Esports"
          title="Find what you enjoy."
        />
        <div className="grid gap-4 md:grid-cols-3">
          {pillars.map((pillar) => (
            <article
              key={pillar.title}
              className="rounded-lg border border-white/12 bg-white/[0.045] p-6 transition duration-300 hover:-translate-y-1 hover:border-ion/60 hover:shadow-signal"
            >
              <h3 className="font-display text-2xl font-bold text-white">
                {pillar.title}
              </h3>
              <p className="mt-4 leading-7 text-steel">{pillar.description}</p>
            </article>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 text-sm">
          <Link href="/leadership" className="inline-flex min-h-11 items-center font-bold text-ion hover:underline">See current leadership</Link>
          <Suspense fallback={null}><LeadershipStatus /></Suspense>
        </div>
      </div>
    </section>
  );
}
