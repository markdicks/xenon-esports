const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");

const { twitchChannel, obsTwitchPlayerUrl, obsTwitchSettingsKey, readObsTwitchSettings } = load("lib/obs-twitch.ts");

test("OBS accepts Twitch channel names and channel links, with a fixed embed origin", () => {
  assert.equal(twitchChannel(" @Mango0o_ZA "), "mango0o_za");
  assert.equal(twitchChannel("https://www.twitch.tv/SparkyCracked/?ref=share"), "sparkycracked");
  for (const input of ["", "https://not-twitch.test/mango", "https://twitch.tv.attacker.test/a", "https://twitch.tv/videos/123", "twitch.tv/alpha/clip/a", "a&muted=false"]) {
    assert.equal(twitchChannel(input), null);
  }
  const player = new URL(obsTwitchPlayerUrl("sparkycracked", "xenonesports.online"));
  assert.equal(player.origin, "https://player.twitch.tv");
  assert.deepEqual(Object.fromEntries(player.searchParams), { channel: "sparkycracked", parent: "xenonesports.online", autoplay: "true", muted: "true" });
});

test("Twitch is opt-in and saved choices are isolated by tournament and stream", () => {
  const tournament = "0123456789abcdef01234567";
  assert.notEqual(obsTwitchSettingsKey("1", tournament), obsTwitchSettingsKey("2", tournament));
  assert.notEqual(obsTwitchSettingsKey("1", tournament), obsTwitchSettingsKey("1", "a".repeat(24)));
  assert.deepEqual(readObsTwitchSettings(null), { channel: "", visible: false });
  assert.deepEqual(readObsTwitchSettings('{"channel":"invalid/path","visible":true}'), { channel: "", visible: false });
  assert.deepEqual(readObsTwitchSettings('{"channel":"mango0o_za","visible":false}'), { channel: "mango0o_za", visible: false });
  assert.deepEqual(readObsTwitchSettings('{"channel":"mango0o_za","visible":true}'), { channel: "mango0o_za", visible: true });
});
