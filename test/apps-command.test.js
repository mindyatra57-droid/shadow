const test = require("node:test");
const assert = require("node:assert/strict");

const { validate, abilityLines, tool } = require("../app/commands");
const apps = require("../app/apps");

test("the three apps are actions the model can take", () => {
  const actions = tool.parameters.properties.steps.items.properties.action.enum;
  for (const action of ["explorer", "terminal", "editor"])
    assert.ok(actions.includes(action), action);
  for (const action of apps.ACTIONS) assert.ok(actions.includes(action), action);
});

test("each app says in words what it can do, so the promise cannot drift", () => {
  const covered = new Set(abilityLines.flatMap((line) => line.covers));
  for (const action of ["explorer", "terminal", "editor"])
    assert.ok(covered.has(action), action);
  const line = abilityLines.find((entry) => entry.covers.includes("explorer"));
  assert.match(line.phrase, /file explorer/);
  assert.match(line.phrase, /terminal/);
  assert.match(line.phrase, /editor/);
});

test("every file explorer action is accepted and an unknown one is refused", () => {
  for (const op of [
    "open",
    "list",
    "up",
    "home",
    "openFile",
    "select",
    "copy",
    "cut",
    "paste",
    "rename",
    "newFolder",
    "delete",
    "search",
    "sort",
    "refresh",
    "close",
  ]) {
    const text = ["rename", "newFolder", "search"].includes(op) ? "name" : "";
    const step = validate([
      { action: "explorer", op, path: "C:\\Users\\Dhairy", text },
    ]);
    assert.equal(step[0].op, op);
  }
  assert.throws(
    () => validate([{ action: "explorer", op: "shred" }]),
    /Say what to do with the files/,
  );
});

test("a rename without a name, or a name that is a path, is refused", () => {
  assert.throws(() => validate([{ action: "explorer", op: "rename" }]), /Say what to call it/);
  assert.throws(
    () => validate([{ action: "explorer", op: "rename", text: "..\\other\\name.txt" }]),
    /A name is not a path/,
  );
  assert.throws(
    () => validate([{ action: "explorer", op: "newFolder", text: "a/b" }]),
    /A name is not a path/,
  );
  assert.throws(
    () => validate([{ action: "explorer", op: "search", text: "" }]),
    /Say what to look for/,
  );
});

test("a sort is one of the four the window knows", () => {
  assert.equal(validate([{ action: "explorer", op: "sort", text: "size" }])[0].text, "size");
  assert.throws(
    () => validate([{ action: "explorer", op: "sort", text: "colour" }]),
    /Sort by name, size, when or kind/,
  );
});

test("a terminal step carries one command, and nothing else", () => {
  const steps = validate([{ action: "terminal", op: "run", command: "  npm test  " }]);
  assert.equal(steps[0].command, "npm test");
  assert.equal(steps[0].text, undefined);
  assert.throws(() => validate([{ action: "terminal", op: "run" }]), /one command/);
  assert.throws(
    () => validate([{ action: "terminal", op: "run", command: "x".repeat(2001) }]),
    /one command/,
  );
  assert.throws(() => validate([{ action: "terminal", op: "sudo" }]), /Say what to do in the terminal/);
});

test("moving the terminal needs a folder", () => {
  const steps = validate([{ action: "terminal", op: "cd", path: "C:\\work" }]);
  assert.equal(steps[0].path, "C:\\work");
  assert.throws(() => validate([{ action: "terminal", op: "cd" }]), /which folder/);
});

test("the editor opens a file by path and refuses an open with no file", () => {
  assert.equal(validate([{ action: "editor", op: "open", path: "app/main.js" }])[0].path, "app/main.js");
  assert.throws(() => validate([{ action: "editor", op: "open" }]), /which file to open/);
  assert.throws(() => validate([{ action: "editor", op: "polish" }]), /Say what to do in the editor/);
});

test("typing into the editor needs text, and saving without it is allowed", () => {
  assert.throws(() => validate([{ action: "editor", op: "insert" }]), /put in the file/);
  assert.throws(() => validate([{ action: "editor", op: "find", text: "  " }]), /look for/);
  // Save with no text means "save what the window is holding".
  const steps = validate([{ action: "editor", op: "save" }]);
  assert.equal(steps[0].op, "save");
  assert.equal(steps[0].text, undefined);
});

// The dispatch: one function, three apps, one sentence back.
function fake(answer) {
  const calls = [];
  return {
    calls,
    handle: async (command) => {
      calls.push(command);
      return typeof answer === "function" ? answer(command) : answer;
    },
    apply: async (command) => {
      calls.push(command);
      return typeof answer === "function" ? answer(command) : answer;
    },
  };
}

test("opening the file explorer says where it landed and what is in the folder", async () => {
  const explorer = fake({
    ok: true,
    listing: { dir: "C:\\Users\\Dhairy", summary: "12 items · 3 folders · 9 files · 2.0 MB", rows: [], showing: [] },
  });
  const answer = await apps.execute("explorer", { op: "open" }, { explorer });
  assert.match(answer, /Files is open in C:\\Users\\Dhairy: 12 items/);
  assert.equal(explorer.calls[0].act, "open");
});

test("copying says what was copied, and pasting says where it went", async () => {
  const explorer = fake((command) =>
    command.act === "copy"
      ? { ok: true, copied: "report.pdf", listing: { dir: "d", summary: "", rows: [], showing: [] } }
      : { ok: true, text: "Copied report.pdf into Documents", listing: { dir: "d", summary: "", rows: [], showing: [] } },
  );
  assert.match(await apps.execute("explorer", { op: "copy", path: "d/report.pdf" }, { explorer }), /Copied report\.pdf/);
  assert.match(await apps.execute("explorer", { op: "paste" }, { explorer }), /into Documents/);
});

test("a deletion that is waiting says it is waiting, and that nothing has gone", async () => {
  const explorer = fake({
    ok: true,
    waiting: true,
    question: 'Move "build" to the Recycle Bin?',
    listing: { dir: "d", summary: "", rows: [], showing: [] },
  });
  const answer = await apps.execute("explorer", { op: "delete", path: "d/build" }, { explorer });
  assert.match(answer, /asked first/);
  assert.match(answer, /Recycle Bin/);
  assert.match(answer, /Nothing has run yet/);
});

test("opening a program is reported as a question, not as done", async () => {
  const explorer = fake({
    ok: true,
    waiting: true,
    question: 'Run "setup.exe"? A program can change this PC.',
    listing: { dir: "d", summary: "", rows: [], showing: [], pending: { kind: "open" } },
  });
  const answer = await apps.execute("explorer", { op: "openFile", path: "d/setup.exe" }, { explorer });
  assert.match(answer, /asked first/);
  assert.match(answer, /setup\.exe/);
  assert.match(answer, /Nothing has run yet/);
});

test("a terminal command comes back with what it printed", async () => {
  const terminal = fake({
    ok: true,
    code: 0,
    ms: 300,
    text: "Done in 0.3 s.",
    output: "> shadow@1.1.0 test\n> node --test\n\nall tests passed",
    listing: { cwd: "/tmp", prompt: "$", output: "", running: false, pending: null, status: "", history: [], shell: "sh" },
  });
  const answer = await apps.execute("terminal", { op: "run", command: "npm test" }, { terminal });
  assert.match(answer, /^Ran npm test\. Done in 0\.3 s\./);
  assert.match(answer, /all tests passed/);
});

test("a command that was stopped is not reported as a failure", async () => {
  const terminal = fake({
    ok: false,
    stopped: true,
    code: 1,
    text: "Stopped after 0.2 s.",
    output: "",
    listing: { cwd: "/tmp", prompt: "$", output: "", running: false, pending: null, status: "", history: [], shell: "sh" },
  });
  const answer = await apps.execute("terminal", { op: "run", command: "sleep 10" }, { terminal });
  assert.match(answer, /^Stopped sleep 10\./);
  assert.ok(!/Failed/.test(answer));
});

test("a command that changes something waits for the person", async () => {
  const terminal = fake({
    ok: true,
    waiting: true,
    question: "This command deletes files. Run it?",
    listing: { cwd: "/tmp", prompt: "$", output: "", running: false, pending: {}, status: "", history: [], shell: "sh" },
  });
  const answer = await apps.execute("terminal", { op: "run", command: "rm -rf build" }, { terminal });
  assert.match(answer, /asked first: This command deletes files\. Run it\?/);
});

test("a failure is thrown, so a step is never reported as done", async () => {
  const explorer = fake({ ok: false, reason: "There is no folder at /nope." });
  await assert.rejects(
    () => apps.execute("explorer", { op: "open", path: "/nope" }, { explorer }),
    /There is no folder at \/nope/,
  );
});

test("the editor reports the file it opened, and a save says so", async () => {
  const editor = fake((command) =>
    command.act === "open"
      ? { ok: true, path: "app/main.js", name: "main.js", text: "x", language: "javascript", bytes: 10, lines: 240 }
      : { ok: true, text: "Saved main.js." },
  );
  assert.match(
    await apps.execute("editor", { op: "open", path: "app/main.js" }, { editor }),
    /Opened main\.js: 240 lines of javascript/,
  );
  assert.match(await apps.execute("editor", { op: "save" }, { editor }), /Saved main\.js/);
});

test("sorting backwards says which way backwards is", async () => {
  const explorer = fake((command) => ({
    ok: true,
    sort: { by: command.text, dir: -1 },
    listing: { dir: "d", summary: "", rows: [], showing: [] },
  }));
  assert.match(await apps.execute("explorer", { op: "sort", text: "size" }, { explorer }), /Sorted by size, largest first\./);
  assert.match(await apps.execute("explorer", { op: "sort", text: "name" }, { explorer }), /Sorted by name, Z to A\./);
});

test("an app that is not one of the three is refused by name", async () => {
  await assert.rejects(() => apps.execute("calculator", { op: "open" }, {}), /no app called calculator/);
});
