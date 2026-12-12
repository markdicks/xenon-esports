const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");

test("the OBS overview fetches fresh winners when hidden, reactivates, and clears unpublished results", async (t) => {
  const id = "0123456789abcdef01234567";
  const tab = new EventTarget();
  const page = Object.assign(new EventTarget(), { hidden: true });
  const oldWindow = globalThis.window, oldDocument = globalThis.document;
  let cleanup;
  globalThis.window = tab;
  globalThis.document = page;
  t.after(() => {
    cleanup?.();
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
    if (oldDocument === undefined) delete globalThis.document;
    else globalThis.document = oldDocument;
  });

  const values = [];
  let setup, interval, winner = "Alpha", published = true;
  const component = load("components/brackets/usePublishedBracket.ts", { react: {
    useState(initial) {
      const index = values.push(initial) - 1;
      return [initial, (next) => { values[index] = next; }];
    },
    useRef: (current) => ({ current }),
    useEffect: (fn) => { setup = fn; },
  } });

  t.mock.method(globalThis, "setInterval", (fn, delay) => {
    assert.equal(delay, 5000);
    interval = fn;
    return 1;
  });
  t.mock.method(globalThis, "clearInterval", () => {});
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.match(url, new RegExp(`/api/brackets/${id}\\?overview=\\d+$`));
    assert.equal(options.cache, "no-store");
    assert.deepEqual(options.headers, {});
    return {
      status: published ? 200 : 404, ok: published,
      json: async () => ({ bracket: { id, revision: "same-revision", state: { format: "double" }, matches: [{ winner }] } }),
    };
  });
  const settle = () => new Promise(setImmediate);

  component.usePublishedBracket(id, null, true);
  cleanup = setup();
  await settle();
  assert.equal(values[0].matches[0].winner, "Alpha");

  winner = "Bravo";
  interval();
  await settle();
  assert.equal(values[0].matches[0].winner, "Bravo");

  winner = "Charlie";
  tab.dispatchEvent(new Event("obsSourceActiveChanged"));
  await settle();
  assert.equal(values[0].matches[0].winner, "Charlie");

  published = false;
  tab.dispatchEvent(new Event("obsSourceVisibleChanged"));
  await settle();
  assert.equal(values[0], null);
  assert.equal(values[1], "unpublished");
  assert.equal(fetch.mock.callCount(), 4);
});
