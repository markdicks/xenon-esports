import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AnimatedIntermission } from "@/components/brackets/AnimatedIntermission";
import { ObsBroadcastScene } from "@/components/brackets/ObsBroadcastScene";
import { StreamLineup } from "@/components/brackets/StreamLineup";
import { obsScenes } from "@/lib/obs-scenes";

function sceneInfo(slug: string) {
  const scene = obsScenes.find((item) => item.slug === slug);
  if (!scene) notFound();
  return scene;
}

export function generateStaticParams() {
  return obsScenes.map(({ slug }) => ({ scene: slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ scene: string }> }): Promise<Metadata> {
  const { label, stream } = sceneInfo((await params).scene);
  return { title: `${stream ? `Stream ${stream} ` : ""}${label} | Xenon Esports OBS` };
}

export default async function ScenePage({ params }: { params: Promise<{ scene: string }> }) {
  const scene = sceneInfo((await params).scene);
  if (scene.kind === "stream-lineup" && scene.stream) return <StreamLineup stream={scene.stream} />;
  return scene.kind === "animated-intermission" && scene.stream
    ? <AnimatedIntermission stream={scene.stream} />
    : <ObsBroadcastScene scene={scene} />;
}
