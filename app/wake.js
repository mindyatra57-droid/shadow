const spec = require("./wake.json");

// How sure the recogniser has to be before a sound is allowed to wake it. One
// short word is the easiest thing in the world to confuse with another word, so
// the name alone needs more certainty than a whole command; a spelling that is
// already a guess needs the most. The helper reports a confidence with every
// match, and these numbers are the only place the rule is written down.
const confidence = {
  wake: 0.72,
  variant: 0.85,
  command: 0.58,
  ...spec.confidence,
};

function clean(raw) {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[,.!?]+/g, "")
    .replace(/\s+/g, " ");
}

// A word that only sounds like the name. The helper keeps them in its grammar
// so a similar sound lands on one of these instead of on the name.
const ignored = new Set((spec.ignore || []).map(clean));

// "Shadow" alone wakes it; a greeting in front of the name still counts.
const withoutGreeting = (s) => s.replace(/^(?:hey|hi|hello|okay|ok)\s+/, "");

class Listener {
  until = 0;
  // `heard` is the recogniser's own confidence, 0 to 1. A caller that does not
  // have one (a typed command, a test) is treated as certain.
  hear(raw, now = Date.now(), requirePrefix = false, heard = 1) {
    const said = clean(raw);
    // A near-miss is not the name, however sure the recogniser says it is.
    if (!said || ignored.has(said)) return;
    const bare = withoutGreeting(said);
    const prefix = spec.wake.find(
      (p) => bare === p || bare.startsWith(p + " "),
    );
    const s = prefix ? bare.slice(prefix.length).trim() : bare;
    const command = Object.keys(spec.commands).find((k) =>
      spec.commands[k].includes(s),
    );
    // "Stop" only ever ends something, so it is safe at any confidence.
    if (command === "stop") return "stop";
    const sure = Number(heard);
    // No confidence at all is not evidence. Guessing here is what woke it on a
    // passing word that happened to sound like the name.
    if (!Number.isFinite(sure)) return;
    const needed = command
      ? confidence.command
      : prefix === "shadow"
        ? confidence.wake
        : confidence.variant;
    if (sure < needed) return;
    if (!prefix && (requirePrefix || now >= this.until)) return;
    if (command === "sleep") {
      this.until = 0;
      return command;
    }
    if (!command && (!prefix || s)) return;
    this.until = now + 30000;
    return command || "wake";
  }
}

// A recogniser that quits is usually the microphone being taken by another app.
// Restarting it is worth two tries, not an endless one: each restart used to
// start counting again, so a microphone that never came back was restarted for
// ever, with a fresh process and a fresh message every second.
const RESTART_LIMIT = 2;
const RESTART_WINDOW = 60000;
function canRestart(times, now = Date.now()) {
  return (
    (times || []).filter((at) => now - at < RESTART_WINDOW).length <
    RESTART_LIMIT
  );
}

// Listening goes off while a click is handled, and it has to come back by
// itself once the app is idle again. One attempt was not enough: a click that
// started something slow left it off until the next click.
function shouldRearm({ wakeMode, listening, active, voice, closed } = {}) {
  return !!wakeMode && !listening && !active && !voice && !closed;
}

module.exports = { Listener, shouldRearm, confidence, canRestart };
