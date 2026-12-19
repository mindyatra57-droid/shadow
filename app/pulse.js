const $ = (id) => document.getElementById(id);
// A card is written after the page has loaded, so its words are named here,
// from brand-data.js, which this page loads before this file.
const say = (text) => {
  const brand = window.BRAND;
  if (!brand) return text;
  const names = (brand.legacyNames || []).filter(Boolean);
  return names.reduce((words, old) => words.replaceAll(old, brand.name), text);
};
// What the card says for each kind of event.
const looks = {
  voice: ["listen", "Listening"],
  heard: ["listen", "Heard"],
  missed: ["warn", "Didn’t catch that"],
  wake: ["listen", say("Hey Jiwa")],
  step: ["work", "Working"],
  busy: ["work", "Working"],
  done: ["done", "Done"],
  reply: ["done", say("Jiwa")],
  review: ["warn", "Needs you"],
  notice: ["warn", say("Jiwa")],
  paused: ["warn", "Paused"],
  error: ["error", "Something went wrong"],
};
window.readPulse((event) => {
  const card = $("card");
  if (!event) return card.classList.remove("shown");
  const [tone, title] = looks[event.kind] || ["", say("Jiwa")];
  card.className = tone;
  $("title").textContent = title;
  $("event").textContent = event.text || "";
  // Restart the entrance so a new event is noticed.
  void card.offsetWidth;
  card.classList.add("shown");
});

// A soft two-note chime, synthesized here so no file is needed: rising when
// Jiwa starts listening, falling when it stops. Quiet, short and rounded,
// like a smart speaker's acknowledgement.
// The feeling the model chose colours the words it says, and it colours these
// sounds too: the same two notes sit higher and closer together for happy,
// lower and slower for sad, so a stop in the middle of a sad answer does not
// arrive as a bright little ping.
const feelings = {
  neutral: [1, 1],
  warm: [1.03, 0.96],
  happy: [1.09, 1.08],
  excited: [1.14, 1.16],
  calm: [0.97, 0.86],
  serious: [0.93, 0.9],
  sad: [0.88, 0.78],
  playful: [1.11, 1.12],
};
let audio;
function chime(kind, emotion) {
  audio ??= new AudioContext();
  if (audio.state === "suspended") audio.resume();
  const start = audio.currentTime + 0.03;
  const notes = {
    on: [659.25, 987.77],
    off: [783.99, 523.25],
    complete: [523.25, 659.25],
  }[kind] || [659.25, 987.77];
  const [pitch, pace] = feelings[emotion] || feelings.neutral;
  const out = audio.createGain();
  out.gain.value = 0.16;
  const soften = audio.createBiquadFilter();
  soften.type = "lowpass";
  soften.frequency.value = 3800;
  out.connect(soften).connect(audio.destination);
  notes.forEach((frequency, i) => {
    const at = start + i * (0.12 / pace);
    // A pure tone with faint overtones sounds like a soft bell, not a beep.
    for (const [overtone, level, ring] of [
      [1, 1, 0.9],
      [2, 0.16, 0.45],
      [3, 0.04, 0.25],
    ]) {
      const tone = audio.createOscillator();
      tone.type = "sine";
      tone.frequency.value = frequency * pitch * overtone;
      const env = audio.createGain();
      env.gain.setValueAtTime(0.0001, at);
      env.gain.exponentialRampToValueAtTime(level, at + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, at + ring);
      tone.connect(env).connect(out);
      tone.start(at);
      tone.stop(at + ring + 0.05);
    }
  });
}
window.readChime(chime);
