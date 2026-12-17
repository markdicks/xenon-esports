import { z } from "zod";

export const eventIds = ["valorant-december-2026", "rocket-league-december-2026"] as const;
export const eventIdSchema = z.enum(eventIds);
export type EventId = z.infer<typeof eventIdSchema>;
export const valorantEventId = eventIds[0];
export const rocketLeagueEventId = eventIds[1];
export const rocketLeaguePlanningMonth = "January 2027";
export const pollChoices = [
  { id: "skirmish-2v2", title: "2v2 Skirmish", description: "Smaller teams, with best-of-three (BO3) series." },
  { id: "standard-5v5", title: "5v5 Standard Tournament", description: "A traditional community tournament with full teams of five." },
] as const;
export const choiceSchema = z.enum(["skirmish-2v2", "standard-5v5"]);
export type PollChoice = z.infer<typeof choiceSchema>;
const publicText = (maximum: number) => z.string().trim().max(maximum).refine((value) => !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value));
const linkSchema = z.string().url().max(512).refine((value) => {
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash; } catch { return false; }
});
function sastDay(iso: string) {
  const instant = Date.parse(iso);
  return Number.isFinite(instant) ? new Date(instant + 2 * 3600000).toISOString().slice(0, 10) : "";
}
const tournamentScheduleSchema = z.object({
  firstDay: z.iso.date(), lastDay: z.iso.date(), signupClosesOn: z.iso.date(),
  signupClosesAt: z.iso.datetime().nullable(), checkInOpensAt: z.iso.datetime().nullable(),
  lastDayStartsAt: z.iso.datetime().nullable().optional(),
  preShowStartsAt: z.iso.datetime().nullable().optional(),
  checkInOnTimeClosesAt: z.iso.datetime().nullable().optional(),
  checkInLateClosesAt: z.iso.datetime().nullable().optional(),
}).strict().refine((value) => value.firstDay <= value.lastDay && value.signupClosesOn <= value.firstDay, {
  message: "The registration deadline must be on or before the first tournament day, and the last day must follow the first.",
}).refine((value) => !value.signupClosesAt || sastDay(value.signupClosesAt) === value.signupClosesOn, {
  message: "The registration cutoff time must fall on the registration deadline date in SAST.",
});
export const eventSettingsSchema = z.object({
  name: publicText(100).min(1), description: publicText(1200).min(1),
  startsAt: z.string().datetime().nullable(), format: publicText(200).nullable(),
  status: z.enum(["planning", "announced", "closed", "complete"]),
  pollOpen: z.boolean(), registrationOpen: z.boolean(),
  organisers: z.array(publicText(100).min(1)).max(10), participation: publicText(1200),
  links: z.array(z.object({ label: publicText(80).min(1), url: linkSchema }).strict()).max(5),
  tournament: tournamentScheduleSchema.optional(),
}).strict().superRefine(({ startsAt, tournament }, ctx) => {
  if (!tournament) return;
  const startDay = startsAt ? sastDay(startsAt) : null;
  if (startDay !== null && (startDay < tournament.firstDay || startDay > tournament.lastDay)) {
    ctx.addIssue({ code: "custom", path: ["startsAt"], message: "The confirmed start must fall within the event dates in SAST." });
  }
  if (tournament.lastDayStartsAt && (startDay !== tournament.firstDay || tournament.lastDay === tournament.firstDay ||
      sastDay(tournament.lastDayStartsAt) !== tournament.lastDay)) {
    ctx.addIssue({ code: "custom", path: ["tournament", "lastDayStartsAt"], message: "Set the first and last starts on their respective SAST tournament dates." });
  }
  if (tournament.preShowStartsAt) {
    const preShowDay = sastDay(tournament.preShowStartsAt);
    const tournamentStart = preShowDay === startDay ? startsAt
      : preShowDay === tournament.lastDay ? tournament.lastDayStartsAt : null;
    if (!tournamentStart || Date.parse(tournament.preShowStartsAt) >= Date.parse(tournamentStart)) {
      ctx.addIssue({ code: "custom", path: ["tournament", "preShowStartsAt"], message: "Set the pre-show before the confirmed 5v5 start on the same SAST tournament day." });
    }
  }
  if (startsAt && tournament.signupClosesAt && Date.parse(tournament.signupClosesAt) >= Date.parse(startsAt)) {
    ctx.addIssue({ code: "custom", path: ["tournament", "signupClosesAt"], message: "Registration must close before the tournament starts." });
  }
  const { checkInOpensAt, checkInOnTimeClosesAt, checkInLateClosesAt } = tournament;
  if (checkInOnTimeClosesAt || checkInLateClosesAt) {
    if (!startsAt || !checkInOpensAt || !checkInOnTimeClosesAt || !checkInLateClosesAt ||
        Date.parse(checkInOpensAt) >= Date.parse(checkInOnTimeClosesAt) ||
        Date.parse(checkInOnTimeClosesAt) >= Date.parse(checkInLateClosesAt) ||
        Date.parse(checkInLateClosesAt) >= Date.parse(startsAt)) {
      ctx.addIssue({ code: "custom", path: ["tournament", "checkInLateClosesAt"], message: "Set check-in opening, on-time cutoff and late cutoff in order before the first start." });
    }
  } else if (startsAt && checkInOpensAt && Date.parse(checkInOpensAt) >= Date.parse(startsAt) - 3600000) {
    ctx.addIssue({ code: "custom", path: ["tournament", "checkInOpensAt"], message: "Check-in must open before the cutoff, one hour before the tournament starts." });
  }
});
export type EventSettings = z.infer<typeof eventSettingsSchema>;

export function tournamentCheckInWindow(settings: EventSettings, now = Date.now()) {
  const opensAt = settings.tournament?.checkInOpensAt ?? null;
  const onTimeClosesAt = settings.tournament?.checkInOnTimeClosesAt ?? null;
  const closesAt = settings.tournament?.checkInLateClosesAt ||
    (settings.tournament && settings.startsAt ? new Date(Date.parse(settings.startsAt) - 3600000).toISOString() : null);
  const status = ["closed", "complete"].includes(settings.status) ? "closed"
    : !opensAt || !closesAt ? "unconfigured"
    : now < Date.parse(opensAt) ? "upcoming" : now >= Date.parse(closesAt) ? "closed"
    : onTimeClosesAt && now >= Date.parse(onTimeClosesAt) ? "late" : "open";
  return { opensAt, closesAt, onTimeClosesAt, status };
}

export function tournamentRegistrationAllowed(settings: EventSettings, now = Date.now()) {
  const cutoff = settings.tournament?.signupClosesAt;
  return !["closed", "complete"].includes(settings.status) && (!cutoff || now < Date.parse(cutoff));
}
export const registrationStatuses = ["pending", "accepted", "waitlisted", "declined", "withdrawn"] as const;
export const registrationStatusSchema = z.enum(registrationStatuses);
export const preShowSchema = z.object({
  discordUsername: publicText(120).min(2, "Enter your Discord username or user ID.").refine((value) => !/[\r\n]/.test(value)),
  riotId: publicText(80).min(3).refine((value) => /^[^#\s][^#\r\n]*#[^#\s]+$/.test(value), "Enter your Riot ID including #tag."),
  rank: publicText(60).default(""), region: publicText(100).min(1, "Enter your region or server."),
  availability: publicText(600).min(1, "Tell us when you are available."), message: publicText(600).default(""),
  agreement: z.literal(true, { error: "Please agree to community rules and organiser contact." }),
  requestId: z.string().uuid(), website: z.literal("").default(""),
}).strict();
export type PreShowInput = z.infer<typeof preShowSchema>;
export type PublicEvent = { id: EventId; game: string; available: boolean; settings: EventSettings;
  results: { total: number; votes: Record<PollChoice, number> } | null };
export const publicEventSchema = z.object({ id: eventIdSchema, game: z.string(), available: z.boolean(), settings: eventSettingsSchema,
  results: z.object({ total: z.number().int().nonnegative().safe(), votes: z.object({ "skirmish-2v2": z.number().int().nonnegative().safe(), "standard-5v5": z.number().int().nonnegative().safe() }) }).nullable(),
}).refine((event) => !event.results || event.results.total === event.results.votes["skirmish-2v2"] + event.results.votes["standard-5v5"]);
export const defaultEvents: Record<EventId, { game: string; settings: EventSettings }> = {
  "valorant-december-2026": { game: "Valorant", settings: {
    name: "Valorant - December Community Event", description: "Xenon's first December Valorant community event is in planning. The community will help shape the main event format.",
    startsAt: null, format: null, status: "planning", pollOpen: false, registrationOpen: false,
    organisers: ["Xenon Community", "Xenon Competitive"], participation: "Dates, eligibility and event-specific rules are being finalised. The main format is subject to organiser review, interest levels, player availability and feasibility.", links: [],
  } },
  "rocket-league-december-2026": { game: "Rocket League", settings: {
    name: "Rocket League Community Event", description: "We’re planning a Rocket League event for the Xenon community. We’ll share confirmed details here and in Discord.",
    startsAt: null, format: null, status: "planning", pollOpen: false, registrationOpen: false,
    organisers: ["Xenon Community", "Xenon Competitive"], participation: "The date, format and participation requirements remain unconfirmed. Registration is not open.", links: [],
  } },
};
