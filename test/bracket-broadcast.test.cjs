const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");
const { broadcastPages, broadcastRounds } = load("lib/bracket-broadcast.ts");
const { resolveBracket, applyBracketScore } = load("lib/bracket-contract.ts");

test("broadcast pages keep round order, fit long rounds and use corrected progression", () => {
  const state = {
    name: "Test tournament", format: "single", roundBestOf: 1, finalBestOf: 3, scores: {},
    entrants: Array.from({ length: 12 }, (_, index) => `Test team ${index + 1}`),
  };
  const { matches } = resolveBracket(state);
  const pages = broadcastPages(matches, state.format);
  assert.ok(pages.every((page) => page.matches.length >= 1 && page.matches.length <= 4));
  assert.deepEqual(pages.flatMap((page) => page.matches.map((match) => match.id)), matches.map((match) => match.id));
  assert.equal(pages.at(-1).heading, "Final");
  assert.equal(pages.at(-1).matches[0].bestOf, 3);
  const first = matches.find((match) => match.ready && !match.autoAdvance);
  const result = applyBracketScore(state, first.id, { a: 1, b: 0 }).state;
  const correction = applyBracketScore(result, first.id, { a: 0, b: 1 }).state;
  const correctedPages = broadcastPages(resolveBracket(correction).matches, correction.format);
  assert.equal(correctedPages.flatMap((page) => page.matches).find((match) => match.id === first.id).winner.name, first.teamB.name);
});

test("the unused grand-final reset stays off the broadcast", () => {
  const state = { name: "Double", format: "double", entrants: ["Test A", "Test B", "Test C", "Test D"], roundBestOf: 1, finalBestOf: 3, scores: {} };
  const { matches } = resolveBracket(state);
  assert.ok(matches.some((match) => match.id === "gr" && !match.needed));
  assert.ok(!broadcastPages(matches, state.format).flatMap((page) => page.matches).some((match) => match.id === "gr"));
});

test("the full overview preserves every active match in a large double-elimination bracket", () => {
  const state = { name: "Overview", format: "double", roundBestOf: 1, finalBestOf: 3, scores: {},
    entrants: Array.from({ length: 32 }, (_, index) => `Team ${index + 1}`) };
  const { matches } = resolveBracket(state);
  const rounds = broadcastRounds(matches, state.format);
  assert.deepEqual(rounds.flatMap((round) => round.matches.map((match) => match.id)), matches.filter((match) => match.needed).map((match) => match.id));
  assert.equal(rounds[0].matches.length, 16);
  assert.equal(rounds.findLast((round) => round.lane === "upper").title, "Upper final");
  assert.equal(rounds.at(-1).title, "Grand final");

  const final = matches.find((match) => match.id === "gr");
  const reset = broadcastRounds(matches.map((match) => match === final ? { ...match, needed: true } : match), state.format);
  assert.equal(reset.at(-1).title, "Grand-final reset");
});
