import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StreamSlate } from "@/components/brackets/StreamSlate";
import { StreamCountdown } from "@/components/brackets/StreamCountdown";
import { StreamIntermission } from "@/components/brackets/StreamIntermission";

const scenes = {
  "starting-soon": "Starting Soon",
  intermission: "Intermission",
  "intermission-1": "Stream 1 Intermission",
  "intermission-2": "Stream 2 Intermission",
} as const;
const startingMessage = "The broadcast will begin shortly.";

function sceneInfo(scene: string) {
  if (!Object.hasOwn(scenes, scene)) notFound();
  return scenes[scene as keyof typeof scenes];
}

export function generateStaticParams() {
  return Object.keys(scenes).map((scene) => ({ scene }));
}

export async function generateMetadata({ params }: { params: Promise<{ scene: string }> }): Promise<Metadata> {
  return { title: `${sceneInfo((await params).scene)} | Xenon Esports OBS` };
}

export default async function ScenePage({ params }: { params: Promise<{ scene: string }> }) {
  const { scene } = await params;
  const title = sceneInfo(scene);
  if (scene === "intermission") return <StreamIntermission />;
  if (scene === "intermission-1") return <StreamIntermission stream="1" />;
  if (scene === "intermission-2") return <StreamIntermission stream="2" />;
  return <main className="obs-overlay obs-overlay--slate" aria-label={title}>
    <StreamSlate title={title} message={startingMessage} stacked>
      <StreamCountdown kind="startingSoon" fallback={startingMessage} />
    </StreamSlate>
  </main>;
}
