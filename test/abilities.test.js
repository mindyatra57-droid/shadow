const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { Abilities } = require("../app/abilities");
const { validate } = require("../app/commands");

const temp = () =>
  path.join(fs.mkdtempSync(path.join(os.tmpdir(), "shadow-abilities-")), "a.json");

const morning = {
  name: "Morning",
  phrase: "good morning",
  steps: [
    { action: "open", text: "chrome", effect: "none" },
    { action: "wait", effect: "none" },
  ],
};

test("an ability is saved and comes back after a restart", () => {
  const file = temp();
  const store = new Abilities({ file, validate });
  store.add(morning);
  const reopened = new Abilities({ file, validate });
  assert.deepEqual(reopened.names(), ["Morning"]);
  assert.deepEqual(reopened.match("good morning").steps.length, 2);
});

test("an ability answers only on its exact words", () => {
  const store = new Abilities({ file: temp(), validate });
  store.add(morning);
  assert.ok(store.match("Good morning!"));
  assert.equal(store.match("good morning, open chrome"), null);
  assert.equal(store.match("open chrome"), null);
  assert.equal(store.match(""), null);
});

test("a step the app would refuse is never saved", () => {
  const store = new Abilities({ file: temp(), validate });
  assert.throws(
    () =>
      store.add({
        name: "Bad",
        phrase: "do the bad thing",
        steps: [{ action: "launch_missiles", effect: "none" }],
      }),
    /Unsupported action/,
  );
  assert.deepEqual(store.names(), []);
});

test("an ability needs a name, words, and at most eight steps", () => {
  const store = new Abilities({ file: temp(), validate });
  assert.throws(() => store.add({ phrase: "x", steps: morning.steps }), /name/);
  assert.throws(() => store.add({ name: "x", steps: morning.steps }), /words/);
  assert.throws(
    () =>
      store.add({
        name: "x",
        phrase: "y",
        steps: Array.from({ length: 9 }, () => ({
          action: "wait",
          effect: "none",
        })),
      }),
    /1-8 steps/,
  );
});

test("teaching the same name again replaces it instead of piling up", () => {
  const store = new Abilities({ file: temp(), validate });
  store.add(morning);
  store.add({ ...morning, steps: [{ action: "wait", effect: "none" }] });
  assert.deepEqual(store.names(), ["Morning"]);
  assert.equal(store.match("good morning").steps.length, 1);
});

test("an ability can be removed, and removing a missing one says so", () => {
  const store = new Abilities({ file: temp(), validate });
  store.add(morning);
  assert.equal(store.remove("morning"), true);
  assert.deepEqual(store.names(), []);
  assert.equal(store.remove("morning"), false);
});

test("a corrupt file reads as no abilities instead of crashing", () => {
  const file = temp();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "not json at all");
  const store = new Abilities({ file, validate });
  assert.deepEqual(store.names(), []);
});

test("the teach action is checked like every other action", () => {
  const step = validate([
    {
      action: "teach",
      op: "add",
      effect: "none",
      ability: {
        name: "Morning",
        phrase: "good morning",
        steps: [{ action: "open", text: "chrome", effect: "none" }],
      },
    },
  ])[0];
  assert.equal(step.ability.name, "Morning");
  assert.equal(step.ability.steps.length, 1);
  assert.throws(
    () =>
      validate([
        {
          action: "teach",
          op: "add",
          effect: "none",
          ability: {
            name: "Bad",
            phrase: "bad",
            steps: [{ action: "no_such_action", effect: "none" }],
          },
        },
      ]),
    /Unsupported action/,
  );
  assert.throws(
    () => validate([{ action: "teach", op: "add", effect: "none" }]),
    /ability to write/,
  );
  assert.throws(
    () => validate([{ action: "teach", op: "remove", effect: "none" }]),
    /name the ability/i,
  );
});
