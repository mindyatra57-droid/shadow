const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { Abilities, MAX_ABILITIES } = require("../app/abilities");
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
  assert.equal(store.match("open slack"), null);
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

test("an ability needs a name, words, and at most twenty steps", () => {
  const store = new Abilities({ file: temp(), validate });
  assert.throws(() => store.add({ phrase: "x", steps: morning.steps }), /name/);
  assert.throws(() => store.add({ name: "x", steps: morning.steps }), /words/);
  assert.throws(
    () =>
      store.add({
        name: "x",
        phrase: "y",
        steps: Array.from({ length: 21 }, () => ({
          action: "wait",
          effect: "none",
        })),
      }),
    /1-20 steps/,
  );
  // Eight steps used to be the ceiling and is not any more.
  const longer = store.add({
    name: "Long",
    phrase: "long one",
    steps: Array.from({ length: 12 }, () => ({ action: "wait", effect: "none" })),
  });
  assert.equal(longer.steps.length, 12);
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

test("a phrase with a slot takes the words he says in its place", () => {
  const store = new Abilities({ file: temp(), validate });
  store.add({
    name: "Open anything",
    phrase: "open {app}",
    steps: [{ action: "open", text: "{app}", effect: "none" }],
  });
  const chrome = store.match("open slack");
  assert.equal(chrome.steps[0].text, "slack");
  const word = store.match("Open Slack!");
  assert.equal(word.steps[0].text, "slack");
  assert.deepEqual(word.values, { app: "Slack" });
  // The words around the slot still have to be the phrase's words.
  assert.equal(store.match("slack"), null);
  assert.equal(store.match("please open slack now"), null);
});

test("a slot only ever fills a word into the steps, never adds an action", () => {
  const store = new Abilities({ file: temp(), validate });
  store.add({
    name: "Open anything",
    phrase: "open {app}",
    steps: [{ action: "open", text: "{app}", effect: "none" }],
  });
  // Words that would not be a name at all are not turned into a step.
  assert.equal(store.match("open chrome and then delete everything"), null);
  const long = store.match("open " + "a".repeat(80));
  assert.ok(!long || long.steps.length === 1);
  assert.ok(!long || long.steps[0].text.length <= 40);
});

test("a step cannot use a slot the phrase never offers", () => {
  const store = new Abilities({ file: temp(), validate });
  assert.throws(
    () =>
      store.add({
        name: "Bad",
        phrase: "open it",
        steps: [{ action: "open", text: "{app}", effect: "none" }],
      }),
    /\{app\}/,
  );
  assert.deepEqual(store.names(), []);
});

test("teaching says what the steps would do before anything is saved", () => {
  const store = new Abilities({ file: temp(), validate });
  const good = store.preview({
    name: "Morning",
    phrase: "good morning",
    steps: morning.steps,
  });
  assert.equal(good.ok, true);
  assert.deepEqual(good.lines, ["1) open with chrome", "2) wait"]);
  assert.deepEqual(good.problems, []);
  assert.deepEqual(store.names(), []);

  const bad = store.preview({
    name: "Bad",
    phrase: "do the bad thing",
    steps: [
      { action: "open", text: "chrome", effect: "none" },
      { action: "launch_missiles", effect: "none" },
    ],
  });
  assert.equal(bad.ok, false);
  assert.match(bad.problems.join(" "), /Unsupported action/);
  assert.equal(bad.lines.length, 2);
  assert.deepEqual(store.names(), []);
});

test("the hundredth ability is the limit, and nothing is dropped to make room", () => {
  const file = temp();
  const store = new Abilities({ file, validate });
  for (let i = 0; i < MAX_ABILITIES; i++)
    store.add({
      name: "Ability " + i,
      phrase: "do thing " + i,
      steps: [{ action: "wait", effect: "none" }],
    });
  assert.equal(store.names().length, MAX_ABILITIES);
  assert.throws(
    () =>
      store.add({
        name: "One more",
        phrase: "one more thing",
        steps: [{ action: "wait", effect: "none" }],
      }),
    /limit/,
  );
  // The oldest ability is still there: nothing vanished quietly.
  const reopened = new Abilities({ file, validate });
  assert.equal(reopened.names().length, MAX_ABILITIES);
  assert.equal(reopened.names()[0], "Ability 0");
});

test("a taught ability may hold as many steps as the store keeps", () => {
  const { validate } = require("../app/commands");
  const wait = () => ({ action: "wait", effect: "none" });
  const teach = (count) =>
    validate([
      {
        action: "teach",
        op: "add",
        effect: "none",
        ability: {
          name: "wind down",
          phrase: "wind down",
          steps: Array.from({ length: count }, wait),
        },
      },
    ])[0];
  // Twelve steps is one saved ability, not one call, so it is allowed.
  assert.equal(teach(12).ability.steps.length, 12);
  // Past the store's own limit it is still refused, in the store's words.
  assert.throws(() => teach(21), /1-20 steps/);
});
