const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");
const { defaultEvents, eventSettingsSchema, tournamentCheckInWindow, tournamentRegistrationAllowed, valorantEventId } = load("lib/community-contract.ts");
const { valorantScheduleTime, valorantTournamentDate, valorantTournamentTime, valorantTournamentSchedule } = load("lib/valorant-team-contract.ts");

const schedule = { firstDay: "2026-12-11", lastDay: "2026-12-12", signupClosesOn: "2026-12-10",
  signupClosesAt: "2026-12-10T20:00:00.000Z", checkInOpensAt: "2026-12-12T10:00:00.000Z" };
const settings = { ...defaultEvents[valorantEventId].settings, status: "announced", startsAt: "2026-12-12T12:00:00.000Z", tournament: schedule };

test("legacy single-start schedules keep the one-hour check-in cutoff", () => {
  assert.equal(eventSettingsSchema.safeParse(settings).success, true);
  assert.match(valorantTournamentDate(settings.startsAt, schedule), /11\s*[–-]\s*12 December/);
  assert.equal(valorantTournamentTime(settings), "Starts 12 December at 14:00 SAST");
  assert.equal(tournamentCheckInWindow(settings, Date.parse("2026-12-12T09:59:59.999Z")).status, "upcoming");
  assert.equal(tournamentCheckInWindow(settings, Date.parse(schedule.checkInOpensAt)).status, "open");
  assert.equal(tournamentCheckInWindow(settings, Date.parse("2026-12-12T10:59:59.999Z")).status, "open");
  assert.deepEqual(tournamentCheckInWindow(settings, Date.parse("2026-12-12T11:00:00.000Z")), {
    status: "closed", opensAt: schedule.checkInOpensAt, closesAt: "2026-12-12T11:00:00.000Z", onTimeClosesAt: null,
  });
  const beforeOpeningIsSet = tournamentCheckInWindow({ ...settings, tournament: { ...schedule, checkInOpensAt: null } });
  assert.equal(beforeOpeningIsSet.status, "unconfigured");
  assert.equal(valorantScheduleTime(beforeOpeningIsSet.closesAt), "12 December at 13:00 SAST");
  assert.equal(tournamentCheckInWindow({ ...settings, startsAt: null }).status, "unconfigured");
  assert.equal(tournamentCheckInWindow({ ...settings, tournament: undefined }).status, "unconfigured");
  assert.equal(tournamentRegistrationAllowed(settings, Date.parse(schedule.signupClosesAt)), false);
  assert.equal(tournamentRegistrationAllowed({ ...settings, tournament: { ...schedule, signupClosesAt: null } }), true);
});

test("the confirmed two-day SAST schedule distinguishes both Friday check-in cutoffs", () => {
  const event = { ...settings, startsAt: "2026-12-11T16:00:00.000Z", tournament: {
    ...schedule, lastDayStartsAt: "2026-12-12T14:00:00.000Z", signupClosesAt: "2026-12-10T21:55:00.000Z",
    preShowStartsAt: "2026-12-12T12:00:00.000Z",
    checkInOpensAt: "2026-12-11T15:00:00.000Z", checkInOnTimeClosesAt: "2026-12-11T15:30:00.000Z",
    checkInLateClosesAt: "2026-12-11T15:45:00.000Z",
  } };
  assert.equal(eventSettingsSchema.safeParse(event).success, true);
  assert.match(valorantTournamentSchedule(event), /Day 1.*Friday.*11 December.*18:00 SAST.*Day 2.*Saturday.*12 December.*16:00 SAST/);
  assert.equal(valorantScheduleTime(event.tournament.preShowStartsAt, true), "Saturday, 12 December at 14:00 SAST");
  for (const [time, status] of [["14:59:59.999", "upcoming"], ["15:00:00.000", "open"], ["15:29:59.999", "open"],
    ["15:30:00.000", "late"], ["15:44:59.999", "late"], ["15:45:00.000", "closed"]]) {
    assert.equal(tournamentCheckInWindow(event, Date.parse(`2026-12-11T${time}Z`)).status, status);
  }
  assert.equal(tournamentCheckInWindow({ ...event, status: "closed" }, Date.parse("2026-12-11T15:15:00Z")).status, "closed");
  assert.equal(tournamentRegistrationAllowed(event, Date.parse("2026-12-10T21:54:59.999Z")), true);
  assert.equal(tournamentRegistrationAllowed(event, Date.parse("2026-12-10T21:55:00Z")), false);
  for (const invalid of [{ lastDayStartsAt: "2026-12-11T14:00:00Z" }, { lastDayStartsAt: null }, { checkInLateClosesAt: null },
    { preShowStartsAt: "2026-12-12T14:00:00Z" }, { preShowStartsAt: "2026-12-12T22:00:00Z" },
    { checkInOnTimeClosesAt: "2026-12-11T15:00:00Z" }, { checkInLateClosesAt: event.startsAt }]) {
    assert.equal(eventSettingsSchema.safeParse({ ...event, tournament: { ...event.tournament, ...invalid } }).success, false);
  }
});
test("event config rejects contradictory SAST dates, unconfirmed cutoffs and openings after the deadline", () => {
  for (const input of [
    { ...settings, startsAt: "2026-12-10T21:59:59.000Z" },
    { ...settings, startsAt: "2026-12-12T22:00:00.000Z" },
    { ...settings, startsAt: "bad-date" },
    { ...settings, tournament: { ...schedule, checkInOpensAt: "2026-12-12T11:00:00.000Z" } },
    { ...settings, tournament: { ...schedule, signupClosesAt: "2026-12-10T23:30:00.000Z" } },
  ]) assert.equal(eventSettingsSchema.safeParse(input).success, false);
});

test("captain check-in endpoint requires the existing bot credential and rejects browser-supplied extras", async (t) => {
  const previous = process.env.WEBSITE_BOT_TOKEN;
  process.env.WEBSITE_BOT_TOKEN = "checkin-test-secret";
  t.after(() => { if (previous === undefined) delete process.env.WEBSITE_BOT_TOKEN; else process.env.WEBSITE_BOT_TOKEN = previous; });
  const calls = [];
  const route = load("app/api/bot/valorant-checkin/route.ts", { "@/lib/valorant-operations": {
    checkInValorantCaptain: async (...args) => { calls.push(args); return { checkedAt: "2026-12-11T12:00:00.000Z" }; },
  } });
  const body = { guildId: "111111111111111111", captainId: "222222222222222222" };
  const request = (data, authenticated = true) => route.POST(new Request("https://xenon.test/api/bot/valorant-checkin", {
    method: "POST", body: JSON.stringify(data), headers: authenticated ? { authorization: "Bearer checkin-test-secret" } : {},
  }));
  assert.equal((await request(body, false)).status, 401);
  assert.equal((await request({ ...body, reference: "XEN-VAL-000000000001" })).status, 400);
  assert.equal((await request(body)).status, 200);
  assert.deepEqual(calls, [[body.guildId, body.captainId]]);
});

test("the optional-details endpoint uses the signed browser identity, not a submitted identity or a new signup", async () => {
  const calls = [];
  const route = load("app/api/events/valorant/signup/details/route.ts", {
    "@/lib/community-security": {
      assertCommunityOrigin() {},
      validateCommunityInteraction(_request, proof) { assert.equal(proof, "signed"); return { voterHash: "browser-owner" }; },
    },
    "@/lib/valorant-operations": {
      valorantSignupDetails: async (...args) => { calls.push(args); return { reference: args[0] }; },
    },
  });
  const reference = "XEN-VAL-000000000001";
  const request = (body) => route.POST(new Request("https://xenon.test/api/events/valorant/signup/details", {
    method: "POST", body: JSON.stringify(body),
  }));
  assert.equal((await request({ action: "load", proof: "signed", reference, voterHash: "other" })).status, 400);
  assert.equal((await request({ action: "load", proof: "signed", reference })).status, 200);
  assert.deepEqual(calls, [[reference, "browser-owner", undefined]]);
});
