// Look at an app before touching it.
//
// The model cannot know where Paint's brush is or how VS Code's panels are
// arranged, and guessing is what produces a stray click. So the app is read
// first: the text on screen is grouped into controls with names and positions,
// kept as a map for the session, and the task plans against that map. When the
// map does not match what is on screen, it is thrown away and read again.
//
// Pure functions over the words a frame yields, so it is testable without a
// screen.

const MAX_CONTROLS = 80;
const MAX_LABEL = 48;
const MIN_CONFIDENCE = 0.6;

// Words that end a line belong together: that is how the OCR reports a row.
function groupLines(words) {
  const lines = [];
  let line = [];
  for (const word of words || []) {
    const text = String(word?.text || "").trim();
    if (text) line.push({ ...word, text });
    if (!(word?.flags & 2)) continue;
    if (line.length) lines.push(line);
    line = [];
  }
  if (line.length) lines.push(line);
  return lines;
}

function union(words) {
  return {
    left: Math.min(...words.map((w) => w.rect.left)),
    right: Math.max(...words.map((w) => w.rect.right)),
    top: Math.min(...words.map((w) => w.rect.top)),
    bottom: Math.max(...words.map((w) => w.rect.bottom)),
  };
}

// The controls a frame offers, in reading order, on the same 0-1000 grid the
// rest of the app uses, with the pixel rectangle kept for drawing.
function mapOf({ words, width, height }, { minConfidence = MIN_CONFIDENCE } = {}) {
  if (!width || !height) return { controls: [], width: 0, height: 0 };
  const controls = [];
  const seen = new Set();
  for (const line of groupLines(words)) {
    const confident = line.filter((w) => (w.confidence ?? 1) >= minConfidence);
    if (!confident.length) continue;
    const label = confident
      .map((w) => w.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (!label || label.length > MAX_LABEL) continue;
    const rect = union(confident);
    const x = Math.round((500 * (rect.left + rect.right)) / width);
    const y = Math.round((500 * (rect.top + rect.bottom)) / height);
    const key = label.toLowerCase() + "@" + Math.round(x / 4) + "," + Math.round(y / 4);
    if (seen.has(key)) continue;
    seen.add(key);
    controls.push({
      label,
      x,
      y,
      w: Math.round((500 * (rect.right - rect.left)) / width),
      h: Math.round((500 * (rect.bottom - rect.top)) / height),
      rect,
      confidence: Math.min(...confident.map((w) => w.confidence ?? 1)),
    });
  }
  controls.sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
  return { controls: controls.slice(0, MAX_CONTROLS), width, height };
}

// Tool names worth noticing when reading a drawing app. Only used to say what
// might be selected, never to click anything.
const TOOL_WORDS = [
  "pencil",
  "brush",
  "eraser",
  "fill",
  "text",
  "line",
  "rectangle",
  "ellipse",
  "select",
  "crop",
  "colour picker",
  "color picker",
  "zoom",
];

function guessSelected(map) {
  if (!map?.controls?.length) return { tool: "", sure: false };
  const found = map.controls.filter((control) => {
    const label = control.label.toLowerCase();
    return TOOL_WORDS.some((word) => label === word || label.startsWith(word + " "));
  });
  if (found.length !== 1) return { tool: "", sure: false };
  return { tool: found[0].label, sure: false };
}

// One line per control, in reading order, capped so the answer stays short.
function describe(map, { limit = 40 } = {}) {
  if (!map?.controls?.length) return "I could not find any controls in this window.";
  const lines = map.controls
    .slice(0, limit)
    .map((control) => control.label + " at " + control.x + "," + control.y);
  const extra =
    map.controls.length > limit ? " and " + (map.controls.length - limit) + " more" : "";
  return lines.join("; ") + extra + ".";
}

// The map for the session, one per app. A new read replaces the old one.
class Maps {
  constructor() {
    this.byApp = new Map();
  }
  remember(app, map) {
    const key = String(app || "this window").toLowerCase().slice(0, 60);
    this.byApp.set(key, { ...map, at: Date.now() });
    return key;
  }
  get(app) {
    return this.byApp.get(String(app || "this window").toLowerCase().slice(0, 60)) || null;
  }
  forget(app) {
    return this.byApp.delete(String(app || "this window").toLowerCase().slice(0, 60));
  }
  clear() {
    this.byApp.clear();
  }
}

module.exports = { mapOf, describe, guessSelected, groupLines, Maps, TOOL_WORDS, MAX_CONTROLS };
