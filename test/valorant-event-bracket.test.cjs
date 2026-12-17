const test = require("node:test");
const assert = require("node:assert/strict");
const { renderToStaticMarkup } = require("react-dom/server");
const { createElement } = require("react");
const load = require("./load-typescript.cjs");

const { decemberValorantBracketId: officialId } = load("data/events.ts");
const { defaultEvents, valorantEventId } = load("lib/community-contract.ts");
const { resolveBracket } = load("lib/bracket-contract.ts");
const event = { id: valorantEventId, available: true, settings: { ...defaultEvents[valorantEventId].settings, status: "announced" } };
const signup = { available: true, open: false, lateRequestOpen: false };

function service(brackets, listedId = null) {
  return load("lib/valorant-event-bracket.ts", { "@/lib/brackets": {
    publicBracket: async (id) => brackets[id] ?? null,
    publicValorantBracketId: async () => listedId,
  } });
}

function bracket(scores = {}, overrides = {}) {
  const state = { name: "Test final", format: "double", entrants: ["Alpha", "Bravo"], finalBestOf: 3, roundBestOf: 1, scores };
  return { id: officialId, eventId: valorantEventId, enabled: true, state, ...resolveBracket(state), ...overrides };
}

test("the event follows the official public bracket without selecting a rehearsal or draft", async () => {
  const listedId = "0123456789abcdef01234567";
  const listed = bracket({}, { id: listedId });
  const active = service({ [officialId]: bracket(), [listedId]: listed }, listedId);
  const view = await active.publicValorantEventBracket();
  assert.deepEqual(view, { href: `/brackets/${officialId}`, result: null });
  assert.equal(active.valorantEventBracketDestination(event, signup, view), view.href);
  assert.equal(active.valorantEventBracketDestination(event, { ...signup, lateRequestOpen: true }, view), null);
  assert.equal(active.valorantEventBracketDestination(event, { ...signup, open: true }, view), null);
  assert.equal(active.valorantEventBracketDestination({ ...event, available: false }, signup, view), null);
  assert.equal(active.valorantEventBracketDestination({ ...event, settings: { status: "complete" } }, signup, view), null);
  assert.equal((await service({ [listedId]: listed }, listedId).publicValorantEventBracket()).href, `/brackets/${listedId}`);
  for (const unavailable of [{ enabled: false }, { broadcast: { rehearsal: true } }, { eventId: "rocket-league-december-2026" }]) {
    assert.equal(await service({ [officialId]: bracket({}, unavailable) }).publicValorantEventBracket(), null);
  }
});

test("a double-elimination recap waits for the reset and uses the deciding score in winner-first order", async () => {
  const scores = { u1m1: { a: 2, b: 1 }, gf: { a: 1, b: 2 } };
  assert.equal((await service({ [officialId]: bracket(scores) }).publicValorantEventBracket()).result, null);
  const finished = service({ [officialId]: bracket({ ...scores, gr: { a: 0, b: 2 } }) });
  const view = await finished.publicValorantEventBracket();
  assert.deepEqual(view.result, { champion: "Bravo", runnerUp: "Alpha", finalLabel: "Grand-final reset", finalScore: "2–0", walkover: false, seriesPlayed: 3 });
  assert.equal(finished.valorantEventBracketDestination(event, signup, view), null);
  const noReset = await service({ [officialId]: bracket({ ...scores, gf: { a: 2, b: 1 } }) }).publicValorantEventBracket();
  assert.deepEqual(noReset.result, { champion: "Alpha", runnerUp: "Bravo", finalLabel: "Grand final", finalScore: "2–1", walkover: false, seriesPlayed: 2 });
});

test("the event page redirects during play and renders the recorded overview after the final", async () => {
  const state = { name: "Test final", format: "single", entrants: ["Alpha", "Bravo"], finalBestOf: 3, roundBestOf: 1, scores: { u1m1: { a: 0, b: 2 } } };
  const anchor = ({ href, children }) => createElement("a", { href }, children);
  const redirect = (href) => { throw Object.assign(new Error("Redirect"), { href }); };
  const page = (data, signupStatus = signup) => load("app/events/valorant/page.tsx", {
    "next/link": { __esModule: true, default: anchor }, "next/navigation": { redirect }, "@/components/ui/Button": { Button: anchor },
    "@/components/layout/Navbar": { Navbar: () => null }, "@/components/layout/Footer": { Footer: () => null },
    "@/components/collaborations/CollaborationHero": { CollaborationHero: ({ children }) => children },
    "@/components/collaborations/EventCollaborators": { EventCollaborators: () => null },
    "@/lib/community-events": { publicCommunityEvent: async () => event },
    "@/lib/valorant-teams": { publicTeamSignupStatus: async () => signupStatus },
    "@/lib/valorant-event-bracket": service({ [officialId]: data }),
  }).default();

  await assert.rejects(page(bracket()), { href: `/brackets/${officialId}` });
  const recap = renderToStaticMarkup(await page(bracket({}, { state, ...resolveBracket(state) })));
  assert.match(recap, /Tournament results/);
  assert.match(recap, /Bravo won 2–0/);
  assert.match(recap, /Runner-up.*Alpha/);
  assert.match(recap, /View full bracket/);
  assert.doesNotMatch(recap, /\/events\/valorant\/(signup|pre-show)/);
  assert.doesNotMatch(renderToStaticMarkup(await page(null)), /\/events\/valorant\/(signup|pre-show)/);
  assert.match(renderToStaticMarkup(await page(null, { ...signup, open: true })), /href="\/events\/valorant\/signup">Sign up for the 5v5/);
});
