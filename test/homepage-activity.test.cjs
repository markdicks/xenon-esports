const test = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const load = require("./load-typescript.cjs");
const { defaultEvents, valorantEventId, rocketLeagueEventId } = load("lib/community-contract.ts");
const { nextHomepageEvent } = load("lib/homepage-activity.ts");

function event(id, settings, available = true) {
  return { id, game: defaultEvents[id].game, available, results: null,
    settings: { ...defaultEvents[id].settings, status: "announced", ...settings } };
}

const tournament = { firstDay: "2026-12-11", lastDay: "2026-12-12", signupClosesOn: "2026-12-10", signupClosesAt: null, checkInOpensAt: null };
const valorant = event(valorantEventId, { startsAt: "2026-12-12T12:00:00.000Z", tournament });
const rocketLeague = event(rocketLeagueEventId, { startsAt: "2026-12-13T12:00:00.000Z" });

test("upcoming events use announced public dates and disappear when they expire", () => {
  const now = Date.parse("2026-12-12T11:59:59.000Z");
  const hidden = event(rocketLeagueEventId, { startsAt: "2026-12-12T12:00:00.000Z" }, false);
  const unpublished = event(rocketLeagueEventId, { status: "planning", startsAt: "2026-12-12T12:00:00.000Z" });
  const selected = nextHomepageEvent([rocketLeague, hidden, unpublished, valorant], now);
  assert.equal(selected.href, "/events/valorant");
  assert.match(selected.detail, /Starts 12 December at 14:00 SAST/);
  assert.equal(nextHomepageEvent([rocketLeague, valorant], now + 1000).href, "/events#rocket-league");

  const dateOnly = event(valorantEventId, { tournament });
  assert.equal(nextHomepageEvent([dateOnly], Date.parse("2026-12-12T21:59:59.999Z")).href, "/events/valorant");
  assert.equal(nextHomepageEvent([dateOnly], Date.parse("2026-12-12T22:00:00.000Z")), null);
});

test("the homepage panel prefers live creators, then the next event, then a published spotlight", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-07T12:00:00Z"));
  let streams = [{ login: "xenoncreator", name: "Xenon Creator", title: "Queueing with Xenon", game: "VALORANT" }];
  let otherEvent = rocketLeague;
  let eventReads = 0;
  const anchor = ({ href, children }) => createElement("a", { href }, children);
  const { WhatsOn } = load("components/home/WhatsOn.tsx", {
    "next/link": { __esModule: true, default: anchor }, "@/components/ui/Button": { Button: anchor },
    "next/image": { __esModule: true, default: (props) => createElement("img", props) },
    "@/lib/twitch-live": { getLiveCreators: async () => streams },
    "@/lib/community-events": { publicCommunityEvent: async () => { eventReads++; return otherEvent; } },
    "@/data/news": { publishedArticle: () => ({ title: "Meet the Team Behind Xenon", slug: "meet-the-team-behind-xenon", summary: "Meet our community leads." }) },
  });
  const markup = async (selected) => renderToStaticMarkup(await WhatsOn({ valorantEvent: Promise.resolve(selected) }));
  assert.match(await markup(valorant), /href="https:\/\/www\.twitch\.tv\/xenoncreator"/);
  assert.equal(eventReads, 0);
  streams = [];
  const confirmed = await markup(valorant);
  assert.match(confirmed, /Next event[\s\S]*href="\/events\/valorant"/);
  assert.match(confirmed, /src="\/collaborations\/ppp\/xenon-ppp-banner\.png" alt=""/);
  assert.match(confirmed, /Starts 12 December at \d{2}:\d{2} SAST/);
  const dateOnly = await markup(event(valorantEventId, { tournament }));
  assert.match(dateOnly, /11\s*[–-]\s*12 December/);
  assert.doesNotMatch(dateOnly, /Starts|SAST/);
  otherEvent = event(rocketLeagueEventId, { status: "closed" });
  assert.match(await markup(event(valorantEventId, { status: "planning" })), /Community spotlight[\s\S]*href="\/updates\/meet-the-team-behind-xenon"/);
});

test("Twitch batches approved channels, shares concurrent reads, and drops stale live results on failure", async (t) => {
  const env = { TWITCH_CLIENT_ID: "fixture-client", TWITCH_CLIENT_SECRET: "fixture-secret", TWITCH_CREATOR_LOGINS: "CreatorA, creatora, creatorb, invalid/channel" };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  let now = 1_800_000_000_000;
  t.mock.method(Date, "now", () => now);
  let fail = false;
  let requestedLogins = ["creatora", "creatorb"];
  let stream = { user_login: "creatora", user_name: "Creator A", type: "live", title: "Ranked", game_name: "VALORANT" };
  const calls = t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    if (url.hostname === "id.twitch.tv") {
      assert.equal(options.body.get("grant_type"), "client_credentials");
      return Response.json({ access_token: "fixture-access", expires_in: 3600 });
    }
    assert.deepEqual(url.searchParams.getAll("user_login"), requestedLogins);
    assert.equal(options.headers.Authorization, "Bearer fixture-access");
    if (fail) return new Response(null, { status: 502 });
    return Response.json({ data: [stream, { ...stream, user_login: "unapproved" }] });
  });
  const { getLiveCreators } = load("lib/twitch-live.ts", { "server-only": {} });
  const responses = await Promise.all([getLiveCreators(), getLiveCreators()]);
  const expected = [{ login: "creatora", name: "Creator A", title: "Ranked", game: "VALORANT" }];
  assert.deepEqual(responses, [expected, expected]);
  assert.equal(calls.mock.calls.length, 2);
  now += 61_000;
  fail = true;
  assert.deepEqual(await getLiveCreators(), []);
  assert.deepEqual(await getLiveCreators(), []);
  assert.equal(calls.mock.calls.length, 3);

  delete process.env.TWITCH_CREATOR_LOGINS;
  requestedLogins = ["sparkycracked", "mango0o_za"];
  fail = false;
  stream = { ...stream, user_login: "mango0o_za", user_name: "Mango0o_ZA" };
  const defaults = load("lib/twitch-live.ts", { "server-only": {} });
  assert.deepEqual(await defaults.getLiveCreators(), [{ ...expected[0], login: "mango0o_za", name: "Mango0o_ZA" }]);
  assert.equal(calls.mock.calls.length, 5);
});
