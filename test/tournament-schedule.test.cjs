const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");

const { buildTournamentSchedule, defaultTournamentSchedule, tournamentCountdowns, tournamentScheduleSchema } = load("lib/tournament-schedule.ts");
const { applyBracketScore, applyBracketWalkover, resolveBracket, withdrawBracketSeed } = load("lib/bracket-contract.ts");
const base = defaultTournamentSchedule();
const adminA = { id: "111111111111111111", name: "Friday admin A" };
const adminB = { id: "222222222222222222", name: "Friday admin B" };
const fixture = (number, format = "single") => ({ name: "Rehearsal", format,
  entrants: Array.from({ length: number }, (_, i) => `Team ${i + 1}`), roundBestOf: 1, finalBestOf: 3, scores: {} });

test("Friday schedules two independent matches at once without overlapping a feeder and its next round", () => {
  const state = fixture(16);
  const result = buildTournamentSchedule(state, { ...base, adminA, adminB, saturdayAdmin: adminA });
  assert.equal(result.friday.length, 12);
  assert.equal(result.fridayAdminsNeeded, 2);
  assert.equal(result.assignmentsNeeded, 0);
  assert.equal(result.overflow.length, 0);
  assert.equal(result.friday[0].start, base.fridayStart);
  assert.equal(result.friday[1].start, base.fridayStart);
  assert.equal(result.friday[0].admin.id, adminA.id);
  assert.equal(result.friday[1].admin.id, adminB.id);
  const planned = new Map(result.friday.map((row) => [row.matchId, row]));
  for (const match of resolveBracket(state).matches) {
    const row = planned.get(match.id);
    if (!row) continue;
    for (const source of [match.a, match.b]) {
      if ("winner" in source) assert.ok(Date.parse(planned.get(source.winner).end) <= Date.parse(row.start));
    }
    assert.ok(result.friday.filter((other) => other.start <= row.start && row.start < other.end).length <= 2);
  }
  assert.deepEqual(result.saturday.map((row) => row.label), ["Semifinal 1", "Semifinal 2", "Final"]);
  assert.equal(result.saturday[0].start, base.saturdayStart);
  assert.equal(result.saturday[1].start, result.saturday[0].end);
  assert.equal(result.saturday[2].start, result.saturday[1].end);
  assert.ok(result.saturday.every((row) => !row.overlap));
});

test("byes and walkovers release Friday slots without removing entrants and a correction restores the slot", () => {
  const state = fixture(6);
  const before = buildTournamentSchedule(state, base);
  assert.equal(before.friday.length, 2);
  assert.equal(before.skipped.filter((row) => row.day === "friday" && row.status === "bye").length, 2);
  const id = before.friday[0].matchId;
  const { state: next } = applyBracketWalkover(state, id, "a");
  const after = buildTournamentSchedule(next, base);
  assert.deepEqual(next.entrants, state.entrants);
  assert.equal(next.scores[id], undefined);
  assert.equal(after.friday.length, 1);
  assert.equal(after.fridayAdminsNeeded, 1);
  assert.equal(after.friday[0].lane, 1);
  assert.ok(after.skipped.some((item) => item.matchId === id && item.status === "walkover" && item.winner));
  assert.deepEqual(after.saturday.map((row) => row.label), ["Semifinal 1", "Semifinal 2", "Final"]);
  const corrected = applyBracketWalkover(next, id, null);
  assert.equal(buildTournamentSchedule(corrected.state, base).friday.length, 2);
  assert.ok(buildTournamentSchedule(withdrawBracketSeed(state, 4).state, base).skipped.some((row) => row.status === "walkover"));
});

test("walkover corrections invalidate downstream outcomes whose teams changed and scored matches keep their played slot", () => {
  const state = fixture(8);
  const one = applyBracketScore(state, "u1m1", { a: 1, b: 0 }).state;
  const two = applyBracketWalkover(one, "u1m2", "a").state;
  const three = applyBracketWalkover(two, "u2m1", "a").state;
  const fixed = applyBracketScore(three, "u1m1", { a: 0, b: 1 });
  assert.deepEqual(fixed.cleared, ["u2m1"]);
  assert.equal(fixed.state.walkovers.u1m2, "a");
  assert.ok(buildTournamentSchedule(fixed.state, base).friday.some((row) => row.matchId === "u1m1" && row.status === "completed"));
});

test("the Friday cutoff leaves overflow visible without adding rounds to Saturday", () => {
  const state = fixture(16);
  const config = { ...base, fridayEnd: "2026-12-11T17:00:00.000Z", finalEarliest: "2026-12-12T16:00:00.000Z" };
  const result = buildTournamentSchedule(state, config);
  assert.equal(result.friday.length, 2);
  assert.equal(result.overflow.length, 10);
  assert.equal(result.saturday.length, 3);
  assert.equal(result.saturday[2].start, config.finalEarliest);
  assert.ok(result.fridayEstimatedEnd > config.fridayEnd);
  assert.equal(tournamentScheduleSchema.safeParse({ ...base, adminA, adminB: adminA }).success, false);
  assert.equal(tournamentScheduleSchema.safeParse({ ...base, fridayEnd: "2026-12-11T22:01:00.000Z" }).success, false);
  assert.equal(tournamentScheduleSchema.safeParse({ ...base, saturdayStart: "2026-12-13T14:00:00.000Z" }).success, false);
  const lateSaturday = buildTournamentSchedule(state, { ...base, saturdayStart: "2026-12-12T19:00:00.000Z" });
  assert.equal(lateSaturday.saturday.at(-1).label, "Final");
  assert.equal(lateSaturday.saturday.at(-1).end, "2026-12-12T23:00:00.000Z");
  assert.deepEqual(lateSaturday.saturdayOverflow, []);
});

test("double elimination reserves a Saturday reset only while the lower side can still force it", () => {
  const state = fixture(4, "double");
  const config = { ...base, saturdayStart: "2026-12-12T11:00:00.000Z" };
  const before = buildTournamentSchedule(state, config);
  assert.deepEqual(before.saturday.map((row) => row.label), ["Upper final", "Lower final", "Grand final", "Grand-final reset"]);
  assert.equal(before.saturday.at(-1).status, "conditional");
  assert.equal(buildTournamentSchedule(state, base).saturday.at(-1).matchId, "gr");
  const finished = ["u1m1", "u1m2", "l1m1", "u2m1", "l2m1", "gf"].reduce((bracket, id) => {
    const bestOf = resolveBracket(bracket).matches.find((item) => item.id === id).bestOf;
    return applyBracketScore(bracket, id, { a: Math.ceil(bestOf / 2), b: 0 }).state;
  }, state);
  assert.equal(buildTournamentSchedule(finished, config).saturday.some((row) => row.matchId === "gr"), false);
});

test("a Saturday Grand Final start is kept when the series and conditional reset run into Sunday SAST", () => {
  const state = fixture(4, "double");
  const startsAt = "2026-12-12T21:30:00.000Z";
  const plan = buildTournamentSchedule(state, base, undefined, { gf: startsAt });
  const final = plan.saturday.find((row) => row.matchId === plan.finalMatchId);
  assert.equal(final.start, startsAt);
  assert.equal(final.requestedStart, startsAt);
  assert.equal(final.end, "2026-12-12T23:50:00.000Z");
  const reset = plan.saturday.find((row) => row.matchId === "gr");
  assert.equal(reset.start, final.end);
  assert.equal(reset.status, "conditional");
  assert.deepEqual(plan.saturdayOverflow, []);
});

test("a manual start can move a match earlier after a completed match frees the lane", () => {
  const state = fixture(4);
  const matchId = "u1m2";
  const requested = "2026-12-12T14:15:00.000Z";
  const pending = buildTournamentSchedule(state, base, undefined, { [matchId]: requested });
  assert.equal(pending.saturday.find((row) => row.matchId === matchId).start, "2026-12-12T14:50:00.000Z");
  const played = applyBracketScore(state, "u1m1", { a: 1, b: 0 }).state;
  const adjusted = buildTournamentSchedule(played, base, undefined, { [matchId]: requested });
  assert.equal(adjusted.saturday.find((row) => row.matchId === matchId).start, requested);
  assert.equal(adjusted.saturday.find((row) => row.matchId === "u2m1").start, "2026-12-12T15:05:00.000Z");
  const countdowns = tournamentCountdowns(adjusted, null, new Set(), Date.parse(base.saturdayStart));
  assert.equal(countdowns.startingSoon.startsAt, base.saturdayStart);
  assert.equal(countdowns.intermission.startsAt, requested);
});

test("countdowns skip old days and move from the next match when it begins", () => {
  const schedule = buildTournamentSchedule(fixture(8), base);
  const now = Date.parse("2026-12-12T14:01:00.000Z");
  const next = schedule.saturday[0], second = schedule.saturday[1];
  assert.equal(tournamentCountdowns(schedule, null, new Set(), now).intermission.startsAt, next.start);
  const broadcast = "2026-12-12T13:55:00.000Z";
  const targets = tournamentCountdowns(schedule, broadcast, new Set([next.matchId]), now);
  assert.equal(targets.startingSoon.startsAt, broadcast);
  assert.equal(targets.intermission.startsAt, second.start);
  assert.equal(tournamentCountdowns(schedule, null, new Set(schedule.saturday.map((slot) => slot.matchId)), now).intermission, null);
});

test("Friday lower rounds can move to Saturday at 15:00 without dropping feeder or lane constraints", () => {
  let state = fixture(8, "double");
  for (const matchId of ["u1m1", "u1m2", "u1m3", "u1m4", "u2m1", "u2m2"]) {
    state = applyBracketScore(state, matchId, { a: 1, b: 0 }).state;
  }
  const config = { ...base, adminA, adminB, saturdayAdmin: adminB };
  assert.deepEqual(buildTournamentSchedule(state, config).friday.filter((row) => row.matchId.startsWith("l1")).map((row) => row.matchId), ["l1m1", "l1m2"]);

  const startsAt = "2026-12-12T13:00:00.000Z";
  const schedule = buildTournamentSchedule(state, config, undefined, { l1m1: startsAt, l1m2: startsAt });
  const saturday = new Map([...schedule.saturday, ...schedule.saturdayOverflow].map((row) => [row.matchId, row]));
  assert.equal(schedule.friday.some((row) => row.matchId.startsWith("l")), false);
  assert.equal(saturday.get("l1m1").start, startsAt);
  assert.equal(saturday.get("l1m2").start, startsAt);
  assert.notEqual(saturday.get("l1m1").lane, saturday.get("l1m2").lane);
  assert.notEqual(saturday.get("l1m1").admin.id, saturday.get("l1m2").admin.id);
  assert.ok(saturday.get("l2m1").start >= saturday.get("l1m1").end);
  assert.ok(saturday.get("l2m2").start >= saturday.get("l1m2").end);
  assert.ok(saturday.get("l3m1").start >= saturday.get("l2m1").end);
  assert.ok(saturday.get("l3m1").start >= saturday.get("l2m2").end);
  assert.equal(saturday.get("u3m1").mainLobby, true);
  assert.ok(saturday.get("l4m1").start >= saturday.get("u3m1").end);
  assert.ok(saturday.get("l4m1").start >= saturday.get("l3m1").end);
  assert.equal(tournamentCountdowns(schedule, null, new Set(), Date.parse("2026-12-12T12:55:00.000Z")).intermission.startsAt, startsAt);
});
