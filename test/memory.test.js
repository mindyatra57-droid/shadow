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

// The key the app has on a real PC is Electron's safeStorage. The tests use the
// same shape with a key of their own, so what is checked here is the plumbing.
const crypto = require("node:crypto");
function cipherOf(key = crypto.randomBytes(32)) {
  return {
    seal(text) {
      const iv = crypto.randomBytes(12);
      const box = crypto.createCipheriv("aes-256-gcm", key, iv);
      const body = Buffer.concat([box.update(text, "utf8"), box.final()]);
      return Buffer.concat([iv, box.getAuthTag(), body]).toString("base64");
    },
    open(data) {
      const raw = Buffer.from(data, "base64");
      const box = crypto.createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
      box.setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([box.update(raw.subarray(28)), box.final()]).toString("utf8");
    },
  };
}

test("memory on disk is sealed, and the same entry still reads back", () => {
  const root = temp();
  const memory = new Memory({ root, clock: () => 1700000000000, cipher: cipherOf() });
  memory.add("task", { asked: "Paint me a Goku", result: "Saved to Pictures" });
  const raw = fs.readFileSync(memory.file("task"), "utf8");
  assert.equal(raw.includes("Goku"), false);
  assert.equal(raw.includes("Saved"), false);
  const [entry] = new Memory({ root, cipher: cipherOf() }).list("task");
  // A different key cannot read it, and that is one lost entry, not a crash.
  assert.equal(entry, undefined);
});

test("an entry sealed on this machine reads back after a restart", () => {
  const root = temp();
  const cipher = cipherOf();
  new Memory({ root, clock: () => 1700000000000, cipher }).add("task", {
    asked: "Paint me a Goku",
    result: "Saved to Pictures",
  });
  const [entry] = new Memory({ root, cipher }).list("task");
  assert.equal(entry.asked, "Paint me a Goku");
  assert.equal(entry.result, "Saved to Pictures");
});

test("a memory folder written before the seal still reads, and is sealed in place", () => {
  const root = temp();
  const plain = new Memory({ root, clock: () => 1700000000000 });
  plain.add("task", { asked: "build a site", result: "done" });
  plain.add("chat", { said: "hello" });
  const cipher = cipherOf();
  const sealed = new Memory({ root, cipher });
  // Readable before anything is migrated.
  assert.deepEqual(sealed.list("task").map((e) => e.asked), ["build a site"]);
  const report = sealed.migrate();
  assert.equal(report.lines, 2);
  assert.equal(fs.readFileSync(plain.file("task"), "utf8").includes("build a site"), false);
  // Every entry survived the rewrite.
  assert.deepEqual(sealed.list("task").map((e) => e.asked), ["build a site"]);
  assert.deepEqual(sealed.list("chat").map((e) => e.said), ["hello"]);
  // Running it again has nothing left to do.
  assert.equal(sealed.migrate().lines, 0);
});

test("a line sealed on another machine does not hide the rest of the file", () => {
  const root = temp();
  const memory = new Memory({ root, clock: () => 1700000000000, cipher: cipherOf() });
  memory.add("task", { asked: "first" });
  fs.appendFileSync(memory.file("task"), JSON.stringify({ v: 2, sealed: "not-a-key" }) + "\n");
  const reopened = new Memory({ root, cipher: memory.cipher });
  assert.deepEqual(reopened.list("task").map((e) => e.asked), ["first"]);
});

test("one entry can be deleted without touching the others", () => {
  const root = temp();
  let now = 1700000000000;
  const memory = new Memory({ root, clock: () => (now += 1000), cipher: cipherOf() });
  const first = memory.add("task", { asked: "first" });
  memory.add("task", { asked: "second" });
  assert.equal(memory.remove("task", first.at), true);
  assert.deepEqual(memory.list("task").map((e) => e.asked), ["second"]);
  // A second delete of the same entry says it is already gone.
  assert.equal(memory.remove("task", first.at), false);
});

test("everything can be exported to one file he keeps", () => {
  const root = temp();
  let now = 1700000000000;
  const memory = new Memory({ root, clock: () => (now += 1000), cipher: cipherOf() });
  memory.add("task", { asked: "build a site" });
  memory.add("drawing", { note: "Goku line art" });
  const target = path.join(root, "export", "memory.json");
  const report = memory.export(target);
  assert.equal(report.count, 2);
  const saved = JSON.parse(fs.readFileSync(target, "utf8"));
  assert.deepEqual(saved.entries.map((e) => e.kind), ["task", "drawing"]);
  assert.equal(saved.entries[1].note, "Goku line art");
});

test("an answer is written onto the same line as the question", () => {
  const root = temp();
  const memory = new Memory({ root, clock: () => 1700000000000, cipher: cipherOf() });
  const asked = memory.add("chat", { said: "aaj mausam kaisa hai" });
  const merged = memory.amend("chat", asked.at, { replied: "Dhoop hai, 28 degrees" });
  assert.equal(merged.said, "aaj mausam kaisa hai");
  assert.equal(merged.replied, "Dhoop hai, 28 degrees");
  const [entry] = memory.list("chat");
  assert.equal(entry.replied, "Dhoop hai, 28 degrees");
});

test("a word finds its other name: a reel is a video", () => {
  const memory = new Memory({ root: temp(), clock: () => 1700000000000 });
  memory.add("video", { note: "made a video from the photos" });
  memory.add("task", { asked: "build a website for my portfolio" });
  const hits = memory.find("reel");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, "video");
});

test("a picture is found by any of its names, and a miss stays a miss", () => {
  const memory = new Memory({ root: temp(), clock: () => 1700000000000 });
  memory.add("drawing", { note: "Goku line art" });
  assert.equal(memory.find("photos").length, 0);
  memory.add("drawing", { note: "a photo of the terrace" });
  assert.equal(memory.find("picture")[0].entry.note, "a photo of the terrace");
  assert.equal(memory.find("goku")[0].entry.note, "Goku line art");
  assert.equal(memory.find("tax return").length, 0);
});

test("a plural or a longer form of the word still finds it", () => {
  const memory = new Memory({ root: temp(), clock: () => 1700000000000 });
  memory.add("task", { asked: "edit the videos from Sunday" });
  assert.equal(memory.find("video").length, 1);
  memory.add("task", { asked: "open the settings window" });
  assert.equal(memory.find("windows").length, 1);
});

test("entries this machine cannot open are counted, not passed off as empty", () => {
  const root = temp();
  const key = crypto.randomBytes(32);
  new Memory({ root, clock: () => 1700000000000, cipher: cipherOf(key) }).add(
    "task",
    { asked: "Paint me a Goku", result: "Saved to Pictures" },
  );
  // No key at all: the app must say why nothing came back.
  const noKey = new Memory({ root });
  assert.deepEqual(noKey.find("Goku"), []);
  assert.equal(noKey.locked, 1);
  // A key that is not the one it was sealed with is the same story.
  const wrongKey = new Memory({ root, cipher: cipherOf() });
  assert.deepEqual(wrongKey.find("Goku"), []);
  assert.equal(wrongKey.locked, 1);
  // With the right key the entry is there, and nothing is counted as locked.
  const right = new Memory({ root, cipher: cipherOf(key) });
  assert.equal(right.find("Goku").length, 1);
  assert.equal(right.locked, 0);
  // The count is per read, not a running total.
  assert.equal(right.find("nothing here").length, 0);
  assert.equal(right.locked, 0);
});
