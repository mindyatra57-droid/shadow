const test = require("node:test");
const assert = require("node:assert/strict");

const { capabilities, abilityLines, tool } = require("../app/commands");

const actions = tool.parameters.properties.steps.items.properties.action.enum;

test("every action the model can take is said in words", () => {
  const covered = new Set(abilityLines.flatMap((line) => line.covers));
  const missing = actions.filter((a) => !covered.has(a));
  assert.deepEqual(missing, [], "actions with no capability line");
});

test("no capability line covers an action that no longer exists", () => {
  const known = new Set(actions);
  const stale = abilityLines.flatMap((line) =>
    line.covers.filter((a) => !known.has(a)),
  );
  assert.deepEqual(stale, [], "capability lines for actions that are gone");
});

test("the Windows and other-platform lines do not both appear", () => {
  const windows = capabilities("win32").can;
  const linux = capabilities("linux").can;
  assert.ok(windows.some((line) => /install an app by name on Windows, after/.test(line)));
  assert.ok(!windows.some((line) => /on Windows only/.test(line)));
  assert.ok(linux.some((line) => /on Windows only/.test(line)));
  assert.ok(!linux.some((line) => /after checking the exact package/.test(line)));
});

test("what it holds back on is a rule, not a missing feature", () => {
  const { cannot } = capabilities("win32");
  assert.ok(cannot.some((line) => /Defender|SmartScreen/.test(line)));
  // The old line said it could not run in the background, which stopped being
  // true when the queue landed. Nothing may claim that again.
  assert.ok(!cannot.some((line) => /^keep working after a task ends/.test(line)));
});

test("asking to contact the person who made it opens his pages, and asking who made it does not", () => {
  const { local } = require("../app/commands");
  for (const phrase of [
    "mujhe tumhe banane wale se contact karna hai",
    "tumhe banane wale se baat karni hai",
    "contact the person who made you",
    "I want to talk to your developer",
  ])
    assert.equal(local(phrase, "en")?.action, "contact", phrase);
  // A question about the maker is answered in words, not by opening a browser.
  assert.notEqual(local("who made you", "en")?.action, "contact");
});
