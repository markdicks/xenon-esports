import Image from "next/image";
import Link from "next/link";
import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { PageIntro } from "@/components/layout/PageIntro";
import type { TeamCoach, TeamPlayer, TeamRoster } from "./rosters";
import "./teams.css";

export function TeamsView({ rosters }: { rosters: readonly TeamRoster[] }) {
  const rocketLeagueRosters = rosters.filter(({ id }) => id !== "valorant-roster");
  const valorantRosters = rosters.filter(({ id }) => id === "valorant-roster");
  const coaches = new Map<string, { profile: TeamCoach; teams: { id: string; name: string }[] }>();
  for (const roster of rosters) {
    for (const coach of roster.coaches || []) {
      const entry = coaches.get(coach.id) || { profile: coach, teams: [] };
      if (!entry.teams.some(({ id }) => id === roster.id)) entry.teams.push({ id: roster.id, name: roster.name });
      coaches.set(coach.id, entry);
    }
  }
  return (
    <main className="xenon-shell min-h-screen">
      <Navbar />
      <PageIntro backdrop="TEAMS" title="Xenon teams" description="Meet our Rocket League and VALORANT players and coaching staff." />

      <div className="mx-auto max-w-7xl space-y-14 px-5 py-12 sm:px-8 sm:py-16">
        <section id="rocket-league" className="scroll-mt-28" aria-labelledby="rocket-league-title">
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-5 gap-y-2">
            <h2 id="rocket-league-title" className="font-display text-3xl font-black text-white sm:text-4xl">Rocket League</h2>
            <Link href={{ pathname: "/updates", query: { category: "Rocket League" } }} className="text-sm font-semibold text-ion hover:underline">Rocket League news <span aria-hidden="true">→</span></Link>
          </div>
          <RosterGrid rosters={rocketLeagueRosters} />
        </section>

        <section id="valorant" className="scroll-mt-28 border-t border-white/15 pt-8" aria-labelledby="valorant-title">
          <h2 id="valorant-title" className="font-display text-3xl font-black text-white sm:text-4xl">VALORANT</h2>
          {valorantRosters.length ? (
            <div className="mt-6"><RosterGrid rosters={valorantRosters} /></div>
          ) : (
            <p className="mt-3 max-w-2xl leading-7 text-steel">Our competitive roster is in development. If you’d like to play for Xenon, tell us about your game and the roles you play.</p>
          )}
          <Link href="/join/interest?areas=Competitive&opportunity=valorant-roster" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-ion hover:underline">Express VALORANT interest <span aria-hidden="true">→</span></Link>
        </section>

        {coaches.size ? (
          <section id="coaches" className="scroll-mt-28 border-t border-white/15 pt-8" aria-labelledby="coaches-title">
            <h2 id="coaches-title" className="mb-6 font-display text-3xl font-black text-white sm:text-4xl">Coaching staff</h2>
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {[...coaches.values()].map(({ profile, teams }) => (
                <li key={profile.id} id={`coach-${profile.id}`} className="team-profile-card team-profile-coach scroll-mt-28 rounded-lg border border-white/10 p-4 sm:p-5">
                  <ProfilePortrait person={profile} />
                  <div className="relative z-10">
                    <div className="flex items-center gap-3">
                      {profile.avatar ? <Image src={profile.avatar} alt="" width={56} height={56} className="h-14 w-14 shrink-0 rounded-md object-cover" /> : null}
                      <h3 className="break-words font-display text-xl font-bold text-white">{profile.name}</h3>
                    </div>
                    <ul aria-label={`Teams coached by ${profile.name}`} className="mt-3 flex flex-wrap gap-2">
                      {teams.map((team) => (
                        <li key={team.id}><a href={`#${team.id}`} className="inline-flex items-center rounded border border-ion/30 bg-carbon/70 px-2.5 py-2 text-xs font-semibold text-ion hover:border-ion">{team.name}</a></li>
                      ))}
                    </ul>
                    {profile.bio ? <p className="mt-3 whitespace-pre-line break-words text-sm leading-6 text-steel">{profile.bio}</p> : null}
                    <ProfileLinks name={profile.name} socials={profile.socials} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
      <Footer />
    </main>
  );
}

function ProfilePortrait({ person }: { person: TeamPlayer | TeamCoach }) {
  return person.avatar ? (
    <div className="team-profile-backdrop" aria-hidden="true">
      <Image src={person.avatar} alt="" fill sizes="(min-width: 768px) 300px, 220px" className="object-cover object-right" />
    </div>
  ) : null;
}

function ProfileLinks({ name, socials }: Pick<TeamPlayer, "name" | "socials">) {
  if (!socials?.length) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 border-t border-white/10">
      {socials.map(({ platform, url }) => (
        <li key={platform}>
          <a href={url} aria-label={`${name} on ${platform}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-ion hover:underline">{platform}</a>
        </li>
      ))}
    </ul>
  );
}

function RosterGrid({ rosters }: { rosters: readonly TeamRoster[] }) {
  return (
    <div className="grid gap-5 md:grid-cols-2">
      {rosters.map((roster) => (
        <article key={roster.id} id={roster.id} className="scroll-mt-28 rounded-lg border border-white/10 border-t-2 border-t-volt/80 bg-carbon/70 p-6 sm:p-8">
          <h3 className="font-display text-2xl font-black text-white">{roster.name}</h3>
          {roster.description ? <p className="mt-2 text-sm leading-6 text-steel">{roster.description}</p> : null}
          <div className="mt-6 border-t border-white/10 pt-5">
            <h4 className="text-sm font-semibold text-white">Players</h4>
            {roster.players.length ? (
              <ul className="mt-3 grid gap-3 xl:grid-cols-2">
                {roster.players.map((player, index) => (
                  <li key={`${index}-${player.name}`} className="team-profile-card min-w-0 rounded-md border border-white/10 p-3">
                    <ProfilePortrait person={player} />
                    <div className="relative z-10">
                      <div className="flex min-h-12 items-center gap-3">
                        {player.avatar ? <Image src={player.avatar} alt="" width={48} height={48}
                          className="h-12 w-12 shrink-0 rounded-md object-cover" /> : null}
                        <div className="min-w-0">
                          <h5 className="break-words font-semibold text-white">{player.name}</h5>
                          {player.role ? <p className="mt-0.5 text-sm text-volt">{player.role}</p> : null}
                        </div>
                      </div>
                      <ProfileLinks name={player.name} socials={player.socials} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-sm text-steel">Player names will be announced once confirmed.</p>}
          </div>
          {roster.staff.length ? (
            <div className="mt-5 border-t border-white/10 pt-5">
              <h4 className="text-sm font-semibold text-white">Team staff</h4>
              <dl className="mt-2 grid gap-3 sm:grid-cols-2">
                {roster.staff.map(({ role, name }) => (
                  <div key={role}>
                    <dt className="text-sm text-steel">{role}</dt>
                    <dd className="mt-0.5 flex flex-wrap gap-x-3 text-sm font-semibold text-white">
                      {role === "Coach" && roster.coaches?.length ? roster.coaches.map((coach) => (
                        <a key={coach.id} href={`#coach-${coach.id}`} className="text-ion hover:underline">{coach.name}</a>
                      )) : name ?? "Signed · Name to follow"}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}
