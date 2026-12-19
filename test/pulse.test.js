const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");

// The chime is handed to the page through the preload bridge.
function load() {
  const tones = [];
  const source = fs.readFileSync(path.join(__dirname, "../app/pulse.js"), "utf8");
  const elements = new Map();
  const element = (id) => ({
    id,
    textContent: "",
    className: "",
    offsetWidth: 0,
    classList: { add() {}, remove() {} },
  });
  const sandbox = {
    document: {
      getElementById: (id) => {
        if (!elements.has(id)) elements.set(id, element(id));
        return elements.get(id);
      },
    },
    AudioContext: class {
      currentTime = 1;
      state = "running";
      destination = {};
      async resume() {}
      createGain() {
        return {
          connect: (next) => next,
          gain: {
            value: 0,
            setValueAtTime() {},
            exponentialRampToValueAtTime() {},
          },
        };
      }
      createBiquadFilter() {
        return { type: "", frequency: { value: 0 }, connect: (next) => next };
      }
      createOscillator() {
        const tone = {
          type: "",
          frequency: { value: 0 },
          connect: (next) => next,
          start(at) {
            this.at = at;
          },
          stop() {},
        };
        tones.push(tone);
        return tone;
      }
    },
    setTimeout,
    clearTimeout,
  };
  sandbox.window = sandbox;
  let chime;
  sandbox.readChime = (fn) => (chime = fn);
  sandbox.readPulse = () => {};
  vm.runInNewContext(source, sandbox, { filename: "pulse.js" });
  return { chime: (kind, emotion) => chime(kind, emotion), tones };
}

const firstNote = (tones) => tones.slice(0, 3).map((t) => t.frequency.value);

test("a feeling changes the sound, not only the words", () => {
  const plain = load();
  plain.chime("off");
  const neutral = firstNote(plain.tones);

  const happy = load();
  happy.chime("off", "happy");
  const bright = firstNote(happy.tones);
  assert.ok(bright[0] > neutral[0], "happy sits higher");

  const sad = load();
  sad.chime("off", "sad");
  const low = firstNote(sad.tones);
  assert.ok(low[0] < neutral[0], "sad sits lower");

  // The same feeling also changes how far apart the two notes are.
  const plainAt = plain.tones[3].at;
  const sadAt = sad.tones[3].at;
  assert.ok(sadAt > plainAt, "sad is slower");
});

test("an unknown feeling, or none at all, keeps the plain chime", () => {
  const plain = load();
  plain.chime("on");
  const neutral = firstNote(plain.tones);
  const other = load();
  other.chime("on", "tired");
  assert.deepEqual(firstNote(other.tones), neutral);
  const silent = load();
  silent.chime("on", null);
  assert.deepEqual(firstNote(silent.tones), neutral);
});

test("the chime still answers the three moments it always did", () => {
  for (const kind of ["on", "off", "complete"]) {
    const page = load();
    page.chime(kind);
    assert.equal(page.tones.length, 6, kind + " has two notes of three tones");
  }
  const page = load();
  page.chime("something new");
  assert.equal(page.tones.length, 6);
});
