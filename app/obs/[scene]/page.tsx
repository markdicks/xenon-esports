import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StreamSlate } from "@/components/brackets/StreamSlate";
import { StreamCountdown } from "@/components/brackets/StreamCountdown";

const scenes = {
  "starting-soon": { title: "Starting Soon", message: "The broadcast will begin shortly." },
  intermission: { title: "Intermission", message: "We’ll be back after the break." },
} as const;

function sceneInfo(scene: string) {
  if (!Object.hasOwn(scenes, scene)) notFound();
  return scenes[scene as keyof typeof scenes];
}

export function generateStaticParams() {
  return Object.keys(scenes).map((scene) => ({ scene }));
}

export async function generateMetadata({ params }: { params: Promise<{ scene: string }> }): Promise<Metadata> {
  return { title: `${sceneInfo((await params).scene).title} | Xenon Esports OBS` };
}

export default async function ScenePage({ params }: { params: Promise<{ scene: string }> }) {
  const { scene } = await params;
  const info = sceneInfo(scene);
  return <main className="obs-overlay obs-overlay--slate" aria-label={info.title}>
    <StreamSlate title={info.title} message={info.message} stacked={scene === "starting-soon"}>
      <StreamCountdown kind={scene === "starting-soon" ? "startingSoon" : "intermission"} fallback={info.message} />
    </StreamSlate>
  </main>;
}
