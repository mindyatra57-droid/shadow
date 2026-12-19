const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { Memory } = require("../app/memory");

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "shadow-memory-"));

test("a task is remembered with what was asked and what came of it", () => {
  const memory = new Memory({ root: temp(), clock: () => 1700000000000 });
  memory.add("task", { asked: "Paint me a Goku", result: "Saved to Pictures", ok: true });
  const [entry] = memory.list("task");
  assert.equal(entry.asked, "Paint me a Goku");
  assert.equal(entry.result, "Saved to Pictures");
  assert.equal(entry.ok, true);
  assert.equal(entry.at, 1700000000000);
});

test("each kind has its own folder, and none of them mix", () => {
  const root = temp();
  const memory = new Memory({ root, clock: () => 1700000000000 });
  memory.add("task", { asked: "build a site" });
  memory.add("chat", { said: "hello" });
  assert.ok(fs.existsSync(path.join(root, "task")));
  assert.ok(fs.existsSync(path.join(root, "chat")));
  assert.equal(memory.list("task").length, 1);
  assert.equal(memory.list("chat").length, 1);
  assert.equal(memory.list("drawing").length, 0);
});

test("memory is newest first, and survives a restart", () => {
  const root = temp();
  let now = 1700000000000;
  const memory = new Memory({ root, clock: () => (now += 1000) });
  memory.add("task", { asked: "first" });
  memory.add("task", { asked: "second" });
  const reopened = new Memory({ root });
  assert.deepEqual(
    reopened.list("task").map((e) => e.asked),
    ["second", "first"],
  );
});

test("a half-written line costs one entry, not the whole memory", () => {
  const root = temp();
  const memory = new Memory({ root, clock: () => 1700000000000 });
  memory.add("task", { asked: "kept" });
  fs.appendFileSync(memory.file("task"), '{"at": 17000000000, "ask');
  const reopened = new Memory({ root });
  assert.deepEqual(
    reopened.list("task").map((e) => e.asked),
    ["kept"],
  );
});

test("asking what it made before finds the drawing", () => {
  const root = temp();
  const memory = new Memory({ root, clock: () => 1700000000000 });
  memory.add("drawing", { note: "Goku line art", lines: 42 });
  memory.add("task", { asked: "build a website for my portfolio" });
  const hits = memory.find("kya banwaya tha goku");
  assert.equal(hits[0].kind, "drawing");
  assert.match(hits[0].entry.note, /Goku/);
});

test("a drawing keeps its reference picture, copied in", () => {
  const root = temp();
  const source = path.join(root, "goku.png");
  fs.writeFileSync(source, "not really a png");
  const memory = new Memory({ root: path.join(root, "memory"), clock: () => 1700000000000 });
  const entry = memory.rememberDrawing({ reference: source, lines: 12, points: 300 });
  assert.ok(fs.existsSync(entry.reference));
  assert.equal(fs.readFileSync(entry.reference, "utf8"), "not really a png");
  assert.equal(entry.referenceName, "goku.png");
  // Deleting the original leaves the memory's copy alone.
  fs.rmSync(source);
  assert.ok(fs.existsSync(entry.reference));
});

test("an unknown kind is refused instead of scattered on disk", () => {
  const memory = new Memory({ root: temp() });
  assert.throws(() => memory.add("nonsense", {}), /Unknown memory kind/);
});

test("an empty question finds nothing instead of everything", () => {
  const memory = new Memory({ root: temp() });
  memory.add("task", { asked: "something" });
  assert.deepEqual(memory.find(""), []);
  assert.deepEqual(memory.find("   "), []);
});
