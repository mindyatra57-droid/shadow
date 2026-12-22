const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const files = require("../app/files");

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "shadow-files-"));

test("a folder is listed newest first, folders before files", async () => {
  const dir = temp();
  fs.writeFileSync(path.join(dir, "old.txt"), "one");
  fs.writeFileSync(path.join(dir, "new.txt"), "two");
  fs.mkdirSync(path.join(dir, "inner"));
  const out = await files.list(dir);
  assert.equal(out.count, 3);
  assert.equal(out.entries[0].name, "inner");
  assert.equal(out.entries[0].folder, true);
  assert.ok(out.entries.some((entry) => entry.name === "new.txt"));
});

test("a hidden file stays out of the listing", async () => {
  const dir = temp();
  fs.writeFileSync(path.join(dir, ".secret"), "x");
  fs.writeFileSync(path.join(dir, "shown.txt"), "x");
  const out = await files.list(dir);
  assert.deepEqual(out.entries.map((entry) => entry.name), ["shown.txt"]);
});

test("a file is found by part of its name and by its type", async () => {
  const dir = temp();
  fs.mkdirSync(path.join(dir, "deep", "deeper"), { recursive: true });
  fs.writeFileSync(path.join(dir, "deep", "deeper", "lease-2026.pdf"), "x");
  fs.writeFileSync(path.join(dir, "notes.txt"), "x");
  const byName = await files.find(dir, "lease");
  assert.equal(byName.count, 1);
  assert.equal(byName.entries[0].name, "lease-2026.pdf");
  const byType = await files.find(dir, "*.pdf");
  assert.equal(byType.count, 1);
});

test("a text file is read, and a picture is refused with a sentence", async () => {
  const dir = temp();
  const file = path.join(dir, "plan.md");
  fs.writeFileSync(file, "line one\nline two\n");
  const read = await files.read(file);
  assert.equal(read.lines, 2);
  assert.match(read.text, /line two/);
  fs.writeFileSync(path.join(dir, "photo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  await assert.rejects(() => files.read(path.join(dir, "photo.png")), /not a text file/);
});

test("a long file comes back capped and says so", async () => {
  const dir = temp();
  const file = path.join(dir, "long.txt");
  fs.writeFileSync(file, "a".repeat(500));
  const read = await files.read(file, { maxChars: 100 });
  assert.equal(read.truncated, true);
  assert.equal(read.text.length, 100);
});

test("writing, appending and making a folder", async () => {
  const dir = temp();
  const file = path.join(dir, "made", "note.txt");
  await files.write(file, "first");
  await files.write(file, "\nsecond", { append: true });
  assert.equal(fs.readFileSync(file, "utf8"), "first\nsecond");
  const made = await files.makeFolder(path.join(dir, "empty"));
  assert.ok(fs.statSync(made.path).isDirectory());
});

test("copy, move and rename keep the bytes", async () => {
  const dir = temp();
  const source = path.join(dir, "a.txt");
  fs.writeFileSync(source, "hello");
  const copied = await files.copy(source, path.join(dir, "copies"));
  assert.equal(fs.readFileSync(copied.to, "utf8"), "hello");
  const moved = await files.move(source, path.join(dir, "moved.txt"));
  assert.equal(fs.existsSync(source), false);
  assert.equal(fs.readFileSync(moved.to, "utf8"), "hello");
  const renamed = await files.rename(moved.to, "final.txt");
  assert.equal(path.basename(renamed.path), "final.txt");
  assert.equal(fs.readFileSync(renamed.path, "utf8"), "hello");
});

test("a folder is copied and moved whole", async () => {
  const dir = temp();
  fs.mkdirSync(path.join(dir, "project", "src"), { recursive: true });
  fs.writeFileSync(path.join(dir, "project", "src", "main.js"), "1");
  const copied = await files.copy(path.join(dir, "project"), path.join(dir, "backup"));
  assert.equal(fs.readFileSync(path.join(copied.to, "src", "main.js"), "utf8"), "1");
  const moved = await files.move(path.join(dir, "project"), path.join(dir, "kept"));
  assert.equal(fs.existsSync(path.join(dir, "project")), false);
  assert.ok(fs.existsSync(path.join(dir, "kept", "src", "main.js")));
});

test("deleting removes one thing and refuses a drive and a system folder", async () => {
  const dir = temp();
  const file = path.join(dir, "gone.txt");
  fs.writeFileSync(file, "x");
  const out = await files.remove(file);
  assert.equal(out.path, file);
  assert.equal(fs.existsSync(file), false);
  await assert.rejects(() => files.remove(path.parse(dir).root), /whole drive/);
  assert.equal(files.protectedPath("/etc/hosts"), true);
  assert.equal(files.protectedPath(path.join(os.homedir(), "work", "a.txt")), false);
});

test("a name with a slash in it is refused as a rename", async () => {
  const dir = temp();
  const file = path.join(dir, "a.txt");
  fs.writeFileSync(file, "x");
  await assert.rejects(() => files.rename(file, "b/c.txt"), /not a name/);
  await assert.rejects(() => files.rename(file, ".."), /not a name/);
});

test("a home shortcut and a percent variable are understood", () => {
  assert.equal(files.expand("~/notes"), path.join(os.homedir(), "notes"));
  process.env.SHADOW_TEST_DIR = "/tmp/shadow-var";
  assert.equal(files.expand("%SHADOW_TEST_DIR%/x"), path.resolve("/tmp/shadow-var/x"));
  assert.throws(() => files.expand("   "), /Name a file/);
});

test("sizes read as words a person uses", () => {
  assert.equal(files.human(0), "0 B");
  assert.equal(files.human(1536), "1.5 KB");
  assert.equal(files.human(5 * 1024 * 1024), "5.0 MB");
});

test("a long folder lists the newest files, not the first ones it read", async () => {
  const files = require("../app/files");
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-list-"));
  // Old files first in name order, one new file last: the new one must appear.
  for (let i = 0; i < 30; i++)
    fs.writeFileSync(path.join(dir, "a-" + String(i).padStart(2, "0") + ".txt"), "x");
  const newest = path.join(dir, "zzz-newest.txt");
  fs.writeFileSync(newest, "x");
  const future = new Date(Date.now() + 60000);
  fs.utimesSync(newest, future, future);
  const answer = await files.list(dir, { limit: 5 });
  assert.equal(answer.entries.length, 5);
  assert.equal(answer.entries[0].name, "zzz-newest.txt");
});
