export const preShowCheckInOpensAt = "2026-12-12T11:00:00.000Z";
export const preShowCheckInClosesAt = "2026-12-12T11:30:00.000Z";
export const preShowFirstGameAt = "2026-12-12T12:15:00.000Z";
export const preShowGameMinutes = 10;
export const preShowPlayerLimit = 6;

export const preShowDeliveryOutcomes = ["sent", "account-not-found", "duplicate-account", "dms-closed", "retrying"] as const;
export type PreShowDeliveryOutcome = (typeof preShowDeliveryOutcomes)[number];

export function preShowGame(position: number) {
  const game = Math.ceil(position / 2);
  return { game, startsAt: new Date(Date.parse(preShowFirstGameAt) + (game - 1) * preShowGameMinutes * 60_000).toISOString() };
}
