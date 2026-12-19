// Abilities Shadow writes for itself.
//
// A new ability is data, never code: a name, the words that trigger it, and a
// list of steps built from the actions the app already has. Every step goes
// through the same validator the model's steps go through, so an ability can
// never do something the app could not do by hand, and it can be removed in one
// word. That is what makes teaching itself safe enough to ship.
//
// A phrase can carry a slot: "open {app}" takes whatever he says in that place,
// so one ability covers every app instead of one ability per app. A slot is
// only ever filled with words, never with a new action.
const fs = require("node:fs");
const path = require("node:path");

const MAX_ABILITIES = 100;
const MAX_STEPS = 20;
const MAX_NAME = 60;
const MAX_PHRASE = 120;
const MAX_VALUE = 40;

function clean(text, limit) {
  return String(text == null ? "" : text)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

const SLOT = /\{([\p{L}][\p{L}\p{N} _-]{0,20})\}/gu;

function slotsOf(phrase) {
  const found = [];
  for (const match of String(phrase || "").matchAll(SLOT)) {
    const name = match[1].trim().toLowerCase();
    if (name && !found.includes(name)) found.push(name);
  }
  return found;
}

// The words of a phrase as a pattern: everything fixed is matched as written,
// every slot takes the words he said in its place.
function patternOf(phrase) {
  const source = String(phrase || "");
  let out = "^";
  let last = 0;
  for (const match of source.matchAll(SLOT)) {
    out += source
      .slice(last, match.index)
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out += "(.+?)";
    last = match.index + match[0].length;
  }
  out += source.slice(last).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$";
  return new RegExp(out, "iu");
}

function fillText(text, values) {
  return String(text == null ? "" : text).replace(SLOT, (whole, name) => {
    const key = String(name).trim().toLowerCase();
    return Object.hasOwn(values, key) ? values[key] : whole;
  });
}

function fillSteps(steps, values) {
  const swap = (value) =>
    typeof value === "string" ? fillText(value, values) : value;
  return steps.map((step) => {
    const out = {};
    for (const [key, value] of Object.entries(step || {})) {
      if (key === "ability" && value && typeof value === "object") {
        out.ability = {
          ...value,
          name: swap(value.name),
          phrase: swap(value.phrase),
          steps: Array.isArray(value.steps) ? fillSteps(value.steps, values) : value.steps,
        };
      } else if (Array.isArray(value)) out[key] = value.map(swap);
      else out[key] = swap(value);
    }
    return out;
  });
}

function usedSlots(step) {
  const found = [];
  const walk = (value) => {
    if (typeof value === "string") {
      for (const name of slotsOf(value)) if (!found.includes(name)) found.push(name);
    } else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(step);
  return found;
}

// One line per step, the way a person would read the ability back to himself.
function describeStep(step) {
  const action = String(step?.action || "step");
  const bits = [];
  if (step?.target) bits.push('on "' + clean(step.target, 40) + '"');
  else if (step?.text) bits.push("with " + clean(step.text, 60));
  if (step?.path) bits.push("to " + clean(step.path, 60));
  if (step?.effect && step.effect !== "none") bits.push("(" + step.effect + ")");
  return action + (bits.length ? " " + bits.join(" ") : "");
}

class Abilities {
  constructor({ file, validate, clock = Date.now }) {
    this.file = file;
    this.validate = validate;
    this.clock = clock;
    this.list = this.read();
  }

  read() {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (!Array.isArray(data)) return [];
      return data.filter(
        (a) =>
          a &&
          typeof a.name === "string" &&
          typeof a.phrase === "string" &&
          Array.isArray(a.steps),
      );
    } catch {
      return [];
    }
  }

  // Nothing is ever dropped to make room: a person who is told the limit can
  // choose what goes, and an ability that quietly vanished is worse than one
  // that was never written.
  write(list) {
    if (list.length > MAX_ABILITIES)
      throw Error(
        "That would be " +
          list.length +
          " abilities; the limit is " +
          MAX_ABILITIES +
          ". Remove one first.",
      );
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(list), { mode: 0o600 });
    this.list = list;
    return this.list;
  }

  // A step that does not survive the app's own validator is refused here, so a
  // broken ability is never saved in the first place.
  add({ name, phrase, steps }) {
    const cleanName = clean(name, MAX_NAME);
    const cleanPhrase = clean(phrase, MAX_PHRASE).toLowerCase();
    if (!cleanName) throw Error("An ability needs a name.");
    if (!cleanPhrase) throw Error("An ability needs the words that trigger it.");
    if (!Array.isArray(steps) || !steps.length || steps.length > MAX_STEPS)
      throw Error("An ability has 1-" + MAX_STEPS + " steps.");
    const declared = slotsOf(cleanPhrase);
    steps.forEach((step, index) => {
      for (const slot of usedSlots(step))
        if (!declared.includes(slot))
          throw Error(
            "Step " + (index + 1) + " uses {" + slot + "} but the phrase has no {" + slot + "}.",
          );
    });
    const existing = this.list.findIndex((a) => a.name === cleanName);
    if (existing < 0 && this.list.length >= MAX_ABILITIES)
      throw Error(
        "Shadow already has " +
          MAX_ABILITIES +
          " abilities, which is the limit. Remove one before writing another.",
      );
    const checked = this.validate(JSON.parse(JSON.stringify(steps)), MAX_STEPS);
    const entry = {
      name: cleanName,
      phrase: cleanPhrase,
      steps: checked,
      at: this.clock(),
    };
    const next =
      existing >= 0
        ? this.list.map((a, i) => (i === existing ? entry : a))
        : this.list.concat(entry);
    this.write(next);
    return entry;
  }

  // What an ability would do, before it is saved: every step in order, and
  // anything the app would refuse. Nothing runs and nothing is written, so a
  // bad step is found while it can still be fixed.
  preview({ name, phrase, steps }) {
    const problems = [];
    const cleanName = clean(name, MAX_NAME);
    const cleanPhrase = clean(phrase, MAX_PHRASE).toLowerCase();
    if (!cleanName) problems.push("It needs a name.");
    if (!cleanPhrase) problems.push("It needs the words that trigger it.");
    const list = Array.isArray(steps) ? steps : [];
    if (!list.length) problems.push("It needs at least one step.");
    if (list.length > MAX_STEPS)
      problems.push("An ability has 1-" + MAX_STEPS + " steps.");
    const declared = slotsOf(cleanPhrase);
    const lines = list.map((step, index) => {
      for (const slot of usedSlots(step))
        if (!declared.includes(slot))
          problems.push(
            "Step " +
              (index + 1) +
              " uses {" +
              slot +
              "} but the phrase has no {" +
              slot +
              "}.",
          );
      return index + 1 + ") " + describeStep(step);
    });
    if (list.length && list.length <= MAX_STEPS) {
      try {
        this.validate(JSON.parse(JSON.stringify(list)), MAX_STEPS);
      } catch (error) {
        problems.push(String(error?.message || "A step would be refused."));
      }
    }
    const existing = this.list.some((a) => a.name === cleanName);
    if (!existing && this.list.length >= MAX_ABILITIES)
      problems.push(
        "Shadow already has " + MAX_ABILITIES + " abilities, which is the limit.",
      );
    return {
      ok: problems.length === 0,
      name: cleanName,
      phrase: cleanPhrase,
      slots: declared,
      lines,
      problems,
    };
  }

  remove(name) {
    const wanted = clean(name, MAX_NAME).toLowerCase();
    const next = this.list.filter((a) => a.name.toLowerCase() !== wanted);
    const removed = next.length !== this.list.length;
    if (removed) this.write(next);
    return removed;
  }

  // The words that start an ability. The whole phrase has to be said, so "open
  // chrome" never fires something called "chrome notes"; a slot in the phrase
  // takes the words he says in that place and puts them into the steps.
  match(text) {
    const said = clean(text, MAX_PHRASE + MAX_VALUE).replace(/[.!?]+$/, "");
    if (!said) return null;
    const lower = said.toLowerCase();
    const exact = this.list.find((a) => a.phrase === lower);
    if (exact) return { name: exact.name, steps: exact.steps, values: {} };
    for (const ability of this.list) {
      const values = this.bind(ability, said);
      if (!values) continue;
      // His words are put into the saved steps and checked again: an ability
      // with a slot can only do what a plain step could, so words that do not
      // fit a step do not become a new kind of step.
      try {
        return {
          name: ability.name,
          steps: this.validate(fillSteps(ability.steps, values), MAX_STEPS),
          values,
        };
      } catch {
        continue;
      }
    }
    return null;
  }

  // The values a phrase's slots take from what he said, or null when the words
  // do not fit the phrase at all.
  bind(ability, said) {
    const slots = slotsOf(ability.phrase);
    if (!slots.length) return null;
    const found = patternOf(ability.phrase).exec(said);
    if (!found) return null;
    const values = {};
    slots.forEach((slot, index) => {
      const value = clean(found[index + 1], MAX_VALUE);
      if (value) values[slot] = value;
    });
    if (Object.keys(values).length !== slots.length) return null;
    return values;
  }

  names() {
    return this.list.map((a) => a.name);
  }
}

module.exports = {
  Abilities,
  MAX_ABILITIES,
  MAX_STEPS,
  slotsOf,
  patternOf,
  describeStep,
};
