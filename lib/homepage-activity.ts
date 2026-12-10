import { rocketLeagueEventId, valorantEventId, type PublicEvent } from "@/lib/community-contract";
import { valorantScheduleTime, valorantTournamentDate, valorantTournamentTime } from "@/lib/valorant-team-contract";

const sastMidnight = (date: string) => Date.parse(`${date}T00:00:00+02:00`);

export function nextHomepageEvent(events: PublicEvent[], now = Date.now()) {
  const upcoming = events.flatMap((event) => {
    const { startsAt, status, tournament } = event.settings;
    if (!event.available || status !== "announced") return [];
    const firstStart = startsAt ? Date.parse(startsAt) : tournament ? sastMidnight(tournament.firstDay) : NaN;
    const starts = firstStart <= now && tournament?.lastDayStartsAt ? Date.parse(tournament.lastDayStartsAt) : firstStart;
    const expires = !startsAt && tournament ? sastMidnight(tournament.lastDay) + 86_400_000 : starts;
    return Number.isFinite(starts) && expires > now ? [{ event, starts }] : [];
  }).sort((a, b) => a.starts - b.starts);

  const next = upcoming[0]?.event;
  if (!next) return null;
  const { startsAt, tournament } = next.settings;
  if (next.id === valorantEventId) {
    const date = valorantTournamentDate(startsAt, tournament);
    return {
      id: next.id,
      title: "Xenon x PPP VALORANT Tournament",
      detail: tournament?.lastDayStartsAt ? valorantTournamentTime(next.settings) : startsAt && tournament ? `${date} · Starts ${valorantScheduleTime(startsAt)}` : date,
      href: "/events/valorant",
    };
  }
  return { id: next.id, title: next.settings.name, detail: startsAt ? valorantScheduleTime(startsAt) : null,
    href: next.id === rocketLeagueEventId ? "/events#rocket-league" : "/events" };
}
