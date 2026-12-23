require("../app/i18n").setBrandName(null);
const test = require("node:test");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Notes } = require("../app/notes");

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), "notes-"));

test("off by default: nothing is created and nothing is written", () => {
  const dir = folder();
  const notes = new Notes({ folder: dir, title: "Physics" });
  assert.equal(notes.start(), null);
  assert.equal(notes.hear("Newton's first law"), false);
  assert.equal(notes.capture(Buffer.from("png")), null);
  assert.equal(notes.finish(), null);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("one document, appended as it goes, with images where they belong", () => {
  const dir = folder();
  const notes = new Notes({
    folder: dir,
    title: "Physics",
    enabled: true,
    clock: () => Date.UTC(2026, 11, 19, 4, 30),
  });
  const file = notes.start();
  assert.ok(file && fs.existsSync(file));
  assert.equal(notes.hear("Newton's first law"), true);
  assert.equal(notes.hear("   "), false);
  notes.capture(Buffer.from("png"), "Free body diagram");
  notes.hear("A body stays at rest unless acted on");
  const done = notes.finish();
  assert.equal(done, file);
  const text = fs.readFileSync(file, "utf8");
  assert.match(text, /# Physics/);
  assert.match(text, /Newton's first law/);
  assert.match(text, /!\[Free body diagram\]\(images\/shot-001-/);
  assert.ok(fs.existsSync(path.join(dir, "images", fs.readdirSync(path.join(dir, "images"))[0])));
  // Appending as it goes: the document already held the first line before the end.
  assert.equal(notes.opened, false);
});

test("the writer keeps nothing it was not handed", () => {
  const dir = folder();
  const notes = new Notes({ folder: dir, enabled: true, clock: () => 0 });
  notes.start();
  assert.equal(notes.capture(null), null);
  assert.equal(notes.images, 0);
  assert.ok(!fs.existsSync(path.join(dir, "images")));
});

test("a class note is stamped on the clock of the person in the room", () => {
  // 04:30 UTC is 10:00 in Jaipur. A note taken there must say 10:00, and a
  // class that ends after midnight local time belongs to that local day.
  const script =
    "const {stamp,day}=require(" +
    JSON.stringify(require.resolve("../app/notes")) +
    ");" +
    "console.log(stamp(Date.UTC(2026,11,19,4,30)), day(Date.UTC(2026,11,19,20,30)));";
  const printed = execFileSync(process.execPath, ["-e", script], {
    env: { ...process.env, TZ: "Asia/Kolkata" },
    encoding: "utf8",
  }).trim();
  assert.equal(printed, "10:00 2026-12-20");
});
