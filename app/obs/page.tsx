import type { Metadata } from "next";
import Link from "next/link";
import { CopyObsLink } from "@/components/brackets/CopyObsLink";
import { bracketId } from "@/lib/bracket-contract";
import { publicValorantBracketId } from "@/lib/brackets";
import { obsSceneGroups, obsSceneHref } from "@/lib/obs-scenes";

export const metadata: Metadata = { title: "OBS Stream Links | Xenon Esports" };

export default async function ObsLibrary({ searchParams }: { searchParams: Promise<{ tournament?: string | string[] }> }) {
  const requested = (await searchParams).tournament;
  const tournament = requested === undefined ? await publicValorantBracketId() : bracketId.safeParse(requested).data ?? null;

  return <main className="obs-pack-library xenon-shell px-5 py-10 text-white sm:px-8 sm:py-14">
    <div className="mx-auto max-w-7xl">
      <Link href="/events/valorant" className="obs-pack-preview inline-flex min-h-11 items-center text-sm text-steel hover:text-white">← VALORANT event</Link>
      <h1 className="mt-4 font-display text-4xl font-black sm:text-6xl">OBS Stream Links</h1>
      <p className="mt-4 max-w-2xl leading-7 text-steel">Copy each scene as a 1920 × 1080 OBS Browser Source. Put the Gameplay Bar above your game capture.</p>
      {!tournament ? <p className="mt-3 max-w-2xl text-sm leading-6 text-steel">For a rehearsal or unlisted bracket, open this library from Tournament Admin to attach its matchup data.</p> : null}
      {obsSceneGroups.map((group, index) => <section key={group.label} aria-labelledby={`obs-group-${index}`} className="mt-10">
        <h2 id={`obs-group-${index}`} className="mb-4 font-display text-2xl font-black">{group.label}</h2>
        <div className="obs-pack-group">{group.scenes.map((scene) => {
          const href = obsSceneHref(scene, tournament);
          const label = scene.stream ? `Stream ${scene.stream} ${scene.label}` : scene.label;
          return <article key={scene.slug} className="obs-pack-card">
            <div className="obs-pack-thumb" data-stream={scene.stream} data-kind={scene.kind} aria-hidden="true"><strong>{scene.label}</strong></div>
            <div className="flex flex-wrap items-center gap-2 p-4 text-sm">
              <h3 className="sr-only">{scene.label}</h3>
              <p className="w-full pb-2 text-steel">{scene.description}</p>
              <Link href={href} target="_blank" rel="noreferrer" aria-label={`Preview ${label}`} className="obs-pack-preview inline-flex min-h-11 items-center border border-white/20 px-3 font-bold hover:border-white" prefetch={false}>Preview</Link>
              <CopyObsLink href={href} label={label} />
            </div>
          </article>;
        })}</div>
      </section>)}
    </div>
  </main>;
}
