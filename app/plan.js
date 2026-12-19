// The plan for a task that takes several steps, and where the work has got to.
//
// A plan is the list the person was promised, in their own words, written
// before anything is touched. The app keeps it so the bar can say which step is
// running, so a failure names the step it happened on and what was on screen
// then, and so a stopped task can be picked up instead of started again. Pure
// data and pure functions: no screen, no model.
const fs = require("node:fs");
const path = require("node:path");

const MAX_STEPS = 12;
const MAX_LINE = 90;

// The words worth matching on: what a step is about, not the verb every step
// starts with. "open Paint" and "Opening Paint" are the same step.
const NOISE = new Set([
  "the", "and", "then", "with", "from", "into", "that", "this", "for", "its",
  "his", "her", "our", "out", "new", "one", "all", "use", "make", "open",
  "click", "type", "press", "wait", "save", "find", "search", "go", "get",
  "put", "set", "start", "stop", "done", "next", "step", "again", "here",
]);

function meaningful(text) {
  const out = new Set();
  for (const word of String(text == null ? "" : text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)) {
    if (word.length > 2 && !NOISE.has(word)) out.add(word);
  }
  return out;
}

function overlap(a, b) {
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared;
}

function clean(line) {
  return String(line == null ? "" : line)
    .replace(/^\s*(?:[-*\u2022]|\d+[.)])\s*/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_LINE);
}

class Plan {
  constructor(steps = [], title = "") {
    this.steps = steps.slice(0, MAX_STEPS);
    this.title = String(title || "").slice(0, MAX_LINE);
    this.at = 0;
  }

  // One line per step. A blank line or a single line is not a plan.
  static parse(text, title = "") {
    const lines = String(text == null ? "" : text)
      .split(/\r?\n/)
      .map(clean)
      .filter(Boolean);
    return new Plan(lines, title);
  }

  get length() {
    return this.steps.length;
  }

  get usable() {
    return this.steps.length >= 2;
  }

  get finished() {
    return this.at >= this.steps.length;
  }

  current() {
    return this.finished ? "" : this.steps[this.at];
  }

  // "Step 2 of 5: open Paint"
  progress() {
    if (!this.usable) return "";
    if (this.finished) return "All " + this.steps.length + " steps done.";
    return (
      "Step " +
      (this.at + 1) +
      " of " +
      this.steps.length +
      ": " +
      this.steps[this.at]
    );
  }

  // Only moves forward, and never past the end, so a repeated report cannot
  // make the plan claim more progress than it has.
  advance() {
    if (!this.finished) this.at += 1;
    return this.progress();
  }

  // The bar follows the work, not the model's memory of it. The action being
  // taken is matched against the plan's own words, and the plan moves to the
  // step that work belongs to: a model that never says "next" cannot leave the
  // bar sitting on step 1 while the task runs to the end.
  track(text) {
    if (!this.usable || this.finished) return this.progress();
    const said = meaningful(text);
    if (!said.size) return this.progress();
    let best = this.at;
    let bestScore = 0;
    for (let i = this.at; i < this.steps.length; i++) {
      const score = overlap(said, meaningful(this.steps[i]));
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (bestScore >= 1 && best > this.at) this.at = best;
    return this.progress();
  }

  // Which step a failure belongs to, said the way the plan said it.
  where() {
    if (!this.usable) return "";
    const at = Math.min(this.at, this.steps.length - 1);
    return "Step " + (at + 1) + " of " + this.steps.length + " (" + this.steps[at] + ")";
  }

  // What is still to do, from where the work stopped.
  remaining() {
    return this.finished ? [] : this.steps.slice(this.at);
  }

  spoken() {
    if (!this.steps.length) return "";
    return (
      "Here is the plan: " +
      this.steps.map((step, i) => i + 1 + ") " + step).join("; ") +
      "."
    );
  }

  // Enough to put it back exactly as it was, on the next run of the app.
  toJSON() {
    return { title: this.title, steps: this.steps, at: this.at };
  }

  static fromJSON(data) {
    const plan = new Plan(Array.isArray(data?.steps) ? data.steps : [], data?.title);
    const at = Number(data?.at);
    plan.at = Number.isInteger(at) && at > 0 ? Math.min(at, plan.steps.length) : 0;
    return plan;
  }
}

// What was on screen when a step failed, in one short line: the app in front
// and the few labels that were there. An empty screen says nothing rather than
// something wrong.
function screenNote(screen) {
  const app = clean(screen?.app || "");
  const labels = (Array.isArray(screen?.labels) ? screen.labels : [])
    .map((label) => clean(label))
    .filter(Boolean)
    .slice(0, 3);
  if (app && labels.length)
    return (
      " At that moment the screen showed " +
      app +
      ' with "' +
      labels.join('", "') +
      '".'
    );
  if (app) return " At that moment the app in front was " + app + ".";
  if (labels.length)
    return ' At that moment the screen showed "' + labels.join('", "') + '".';
  return "";
}

// A stopped plan is written down, so it can be picked up where it stopped
// instead of starting over. One file: only the last stopped task matters.
function saveResume(file, { plan, asked } = {}) {
  if (!plan?.usable || plan.finished) return null;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const record = {
    plan: plan.toJSON(),
    asked: clean(asked).slice(0, 300),
    at: Date.now(),
  };
  fs.writeFileSync(file, JSON.stringify(record), { mode: 0o600 });
  return record;
}

function loadResume(file) {
  let record;
  try {
    record = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  const plan = Plan.fromJSON(record?.plan);
  if (!plan.usable) return null;
  return { plan, asked: String(record?.asked || ""), at: Number(record?.at) || 0 };
}

function clearResume(file) {
  try {
    fs.rmSync(file, { force: true });
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  Plan,
  MAX_STEPS,
  screenNote,
  saveResume,
  loadResume,
  clearResume,
};
