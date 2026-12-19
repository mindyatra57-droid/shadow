// The plan for a task that takes several steps, and where the work has got to.
//
// A plan is the list the person was promised, in their own words, written
// before anything is touched. The app keeps it so the bar can say which step is
// running, so a failure names the step it happened on, and so "where are you"
// has a true answer. Pure data and pure functions: no screen, no model.

const MAX_STEPS = 12;
const MAX_LINE = 90;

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

  // Which step a failure belongs to, said the way the plan said it.
  where() {
    if (!this.usable) return "";
    const at = Math.min(this.at, this.steps.length - 1);
    return "Step " + (at + 1) + " of " + this.steps.length + " (" + this.steps[at] + ")";
  }

  spoken() {
    if (!this.steps.length) return "";
    return (
      "Here is the plan: " +
      this.steps.map((step, i) => i + 1 + ") " + step).join("; ") +
      "."
    );
  }
}

module.exports = { Plan, MAX_STEPS };
