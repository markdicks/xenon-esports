import { intermissionStreams, type IntermissionStream } from "@/lib/stream-intermission";

export type ObsScene = {
  slug: string;
  label: string;
  kind: "starting" | "slate" | "intro" | "intermission" | "animated-intermission" | "stream-lineup" | "veto" | "result" | "bar" | "bracket" | "bracket-overview";
  description: string;
  stream?: IntermissionStream;
};

const shared: ObsScene[] = [
  { slug: "starting-soon", label: "Starting Soon", kind: "starting", description: "Opening slate with the broadcast countdown." },
  { slug: "day-1", label: "Day 1", kind: "slate", description: "Title card to open the first tournament day." },
  { slug: "day-2", label: "Day 2", kind: "slate", description: "Title card to open the second tournament day." },
  { slug: "short-break", label: "Short Break", kind: "slate", description: "A general break between segments." },
  { slug: "technical-pause", label: "Technical Pause", kind: "slate", description: "A holding screen for an interrupted broadcast." },
  { slug: "thanks-for-watching", label: "Thanks for Watching", kind: "slate", description: "Closing slate for the end of the stream." },
  { slug: "bracket", label: "Tournament Bracket", kind: "bracket", description: "Round-by-round view with live score updates." },
  { slug: "bracket-overview", label: "Bracket Overview", kind: "bracket-overview", description: "All rounds and scores together on one screen." },
];

const matchScenes: ObsScene[] = [
  { slug: "match-intro", label: "Match Intro", kind: "intro", description: "Introduce the teams, round and series format." },
  { slug: "match-veto", label: "Match Veto", kind: "veto", description: "Show the assigned matchup’s veto progress and confirmed map order." },
  { slug: "intermission", label: "Intermission (Static)", kind: "intermission", description: "Hold on the assigned matchup, team logos and series score." },
  { slug: "animated-intermission", label: "Intermission (Animated)", kind: "animated-intermission", description: "Cycle through this stream’s matchups and results, the tournament and bracket rounds." },
  { slug: "stream-lineup", label: "Ongoing & Next", kind: "stream-lineup", description: "Show the other stream’s match and this stream’s countdown. In OBS Interact, press M for optional Twitch video." },
  { slug: "match-result", label: "Match Result", kind: "result", description: "Show the final series score and winning team." },
  { slug: "match-bar", label: "Gameplay Bar", kind: "bar", description: "A transparent lower strip with teams, map and series score." },
];

export const obsSceneGroups = [
  { label: "Both streams", scenes: shared },
  ...intermissionStreams.map((stream) => ({ label: `Stream ${stream}`, scenes: matchScenes.map((scene) => ({ ...scene, slug: `${scene.slug}-${stream}`, stream })) })),
];

export const obsScenes: ObsScene[] = [
  ...obsSceneGroups.flatMap((group) => group.scenes).filter((scene) => !scene.kind.startsWith("bracket")),
  { slug: "intermission", label: "Intermission", kind: "intermission", description: "The featured or next scheduled matchup." },
];

export function obsSceneHref(scene: ObsScene, tournament: string | null) {
  if (scene.kind === "bracket-overview") return `/obs/brackets/${tournament ?? "preview"}?view=overview`;
  if (scene.kind === "bracket") return `/obs/brackets/${tournament ?? "preview"}`;
  return `/obs/${scene.slug}${tournament ? `?tournament=${tournament}` : ""}`;
}
