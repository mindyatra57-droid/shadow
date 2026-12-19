// Abilities Shadow writes for itself.
//
// A new ability is data, never code: a name, the words that trigger it, and a
// list of steps built from the actions the app already has. Every step goes
// through the same validator the model's steps go through, so an ability can
// never do something the app could not do by hand, and it can be removed in one
// word. That is what makes teaching itself safe enough to ship.
const fs = require("node:fs");
const path = require("node:path");

const MAX_ABILITIES = 40;
const MAX_STEPS = 8;
const MAX_NAME = 60;
const MAX_PHRASE = 120;

function clean(text, limit) {
  return String(text == null ? "" : text)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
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

  write(list) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(list.slice(-MAX_ABILITIES)), {
      mode: 0o600,
    });
    this.list = list.slice(-MAX_ABILITIES);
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
    const checked = this.validate(JSON.parse(JSON.stringify(steps)));
    const existing = this.list.findIndex((a) => a.name === cleanName);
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

  remove(name) {
    const wanted = clean(name, MAX_NAME).toLowerCase();
    const next = this.list.filter((a) => a.name.toLowerCase() !== wanted);
    const removed = next.length !== this.list.length;
    if (removed) this.write(next);
    return removed;
  }

  // The words that start an ability. Matched on the whole phrase, so "open
  // chrome" never fires something called "chrome notes".
  match(text) {
    const said = clean(text, MAX_PHRASE).toLowerCase().replace(/[.!?]+$/, "");
    if (!said) return null;
    const found = this.list.find((a) => a.phrase === said);
    return found ? { name: found.name, steps: found.steps } : null;
  }

  names() {
    return this.list.map((a) => a.name);
  }
}

module.exports = { Abilities, MAX_ABILITIES, MAX_STEPS };
