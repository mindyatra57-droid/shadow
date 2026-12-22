require("../app/i18n").setBrandName(null); // tests assert the source strings
const test = require("node:test"),
  assert = require("node:assert/strict");
const { Listener } = require("../app/wake");
const { local } = require("../app/commands");
test("live wake accepts a named shortcut but never arms unprefixed follow-ups", () => {
  const s = new Listener();
  assert.equal(s.hear("Hey Shadow, open Chrome", 1, true), "open chrome");
  assert.equal(s.hear("open calculator", 2, true), undefined);
  assert.equal(s.hear("Hey Shadow", 3, true), "wake");
  assert.equal(s.hear("stop", 4, true), "stop");
});
test("standby ignores incidental commands", () => {
  const s = new Listener();
  assert.equal(s.hear("open chrome"), undefined);
  assert.equal(s.hear("hey shadow don't open chrome"), undefined);
});
test("wake and follow-ups expire after silence", () => {
  const s = new Listener();
  assert.equal(s.hear("Shadow", 0), "wake");
  assert.equal(s.hear("open calculator", 29000), "open calculator");
  assert.equal(s.hear("scroll down", 46000), "scroll down");
  assert.equal(s.hear("open chrome", 76001), undefined);
});
test("combined, capability question, sleep and stop", () => {
  const s = new Listener();
  assert.equal(s.hear("Hey Shadow, notepad kholo"), "open notepad");
  assert.equal(s.hear("what can you do"), "help");
  assert.equal(s.hear("go to sleep"), "sleep");
  assert.equal(s.hear("open notepad"), undefined);
  assert.equal(s.hear("stop"), "stop");
});
test("only known non-destructive shortcuts accepted", () => {
  const s = new Listener();
  s.hear("hey shadow");
  for (const x of [
    "open notepad",
    "open calculator",
    "open chrome",
    "scroll down",
    "scroll up",
  ])
    assert.ok(local(s.hear(x)));
  for (const x of ["click", "type yes", "press enter", "delete", "send"])
    assert.equal(s.hear(x), undefined);
});

test("Hi Shadow and Hello Shadow wake it too", () => {
  const { Listener } = require("../app/wake");
  const listener = new Listener();
  assert.equal(listener.hear("Hi Shadow", 0), "wake");
  assert.equal(listener.hear("hello shadow open notepad", 1), "open notepad");
});

test("a word that only sounds like the name does not wake it", () => {
  const { Listener } = require("../app/wake");
  const listener = new Listener();
  for (const word of ["shallow", "saddle", "sadho", "shade"])
    assert.equal(listener.hear(word, 0, false, 0.99), undefined, word);
  // The real name at the same confidence still does.
  assert.equal(listener.hear("shadow", 0, false, 0.99), "wake");
});

test("a faint guess is not a wake, a clear command still is", () => {
  const { Listener } = require("../app/wake");
  const listener = new Listener();
  // A recogniser that half-heard something and called it the name.
  assert.equal(listener.hear("shadow", 0, false, 0.55), undefined);
  assert.equal(listener.hear("shadow", 0, false, 0.9), "wake");
  const other = new Listener();
  // A misspelling needs more certainty than the real name.
  assert.equal(other.hear("shado", 0, false, 0.8), undefined);
  assert.equal(other.hear("shado", 0, false, 0.9), "wake");
  const far = new Listener();
  // Far microphone or fan noise: a whole command carries enough words to be
  // sure even when each one is faint.
  assert.equal(far.hear("hey shadow open chrome", 0, false, 0.6), "open chrome");
  assert.equal(far.hear("hey shadow open chrome", 1, false, 0.4), undefined);
});

test("a match with no confidence at all is not evidence", () => {
  const { Listener } = require("../app/wake");
  const listener = new Listener();
  assert.equal(listener.hear("shadow", 0, false, "not a number"), undefined);
  // A typed command has no recogniser behind it and is taken as certain.
  assert.equal(listener.hear("open chrome", 0, false), undefined);
  listener.hear("shadow", 0);
  assert.equal(listener.hear("open chrome", 1), "open chrome");
});

test("listening comes back by itself once nothing is running", () => {
  const { shouldRearm } = require("../app/wake");
  // A click paused it, and the action it started is still running.
  assert.equal(
    shouldRearm({ wakeMode: "local", listening: false, active: true }),
    false,
  );
  assert.equal(
    shouldRearm({ wakeMode: "local", listening: false, active: false }),
    true,
  );
  // He turned it off, so it stays off.
  assert.equal(shouldRearm({ wakeMode: null, listening: false }), false);
  // Already listening, or the window is gone.
  assert.equal(shouldRearm({ wakeMode: "live", listening: true }), false);
  assert.equal(
    shouldRearm({ wakeMode: "live", listening: false, closed: true }),
    false,
  );
  // A voice session keeps it paused until the session ends.
  assert.equal(
    shouldRearm({ wakeMode: "live", listening: false, voice: true }),
    false,
  );
});

test("a recogniser that keeps dying is restarted twice, not for ever", () => {
  const { canRestart } = require("../app/wake");
  const now = Date.now();
  // Two restarts in the last minute are the whole allowance.
  assert.equal(canRestart([], now), true);
  assert.equal(canRestart([now - 5000], now), true);
  assert.equal(canRestart([now - 5000, now - 4000], now), false);
  // Once they are older than a minute, it may try again: the microphone may
  // have been fixed in the meantime.
  assert.equal(canRestart([now - 61000, now - 60000], now), true);
  assert.equal(canRestart(undefined, now), true);
});
