const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const explorer = require("../app/explorer-window");

async function folder(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "shadow-explorer-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  explorer.reset();
  return dir;
}

test("a folder cannot be pasted inside itself, copied or moved", async (t) => {
  const dir = await folder(t);
  // An empty folder on purpose: if the guard ever goes, the copy finishes
  // instead of hanging, and the test fails on the answer rather than the clock.
  await fs.mkdir(path.join(dir, "photos"));
  assert.equal((await explorer.handle({ act: "open", path: dir })).ok, true);
  assert.equal((await explorer.handle({ act: "copy", text: "photos" })).ok, true);
  assert.equal(
    (await explorer.handle({ act: "open", path: path.join(dir, "photos") })).ok,
    true,
  );
  const pasted = await explorer.handle({ act: "paste" });
  assert.equal(pasted.ok, false);
  assert.match(pasted.reason, /inside itself/);
  assert.deepEqual(await fs.readdir(path.join(dir, "photos")), []);
});

test("hidden files do not use up the listing, and are not shown", async (t) => {
  const dir = await folder(t);
  await fs.writeFile(path.join(dir, ".secret"), "x");
  await fs.writeFile(path.join(dir, "notes.md"), "x");
  const opened = await explorer.handle({ act: "open", path: dir });
  assert.equal(opened.ok, true);
  assert.deepEqual(
    opened.listing.rows.map((row) => row.name),
    ["notes.md"],
  );
});

test("a copy of a file keeps the original and makes a second name", async (t) => {
  const dir = await folder(t);
  await fs.writeFile(path.join(dir, "notes.md"), "hello");
  await explorer.handle({ act: "open", path: dir });
  assert.equal((await explorer.handle({ act: "copy", text: "notes.md" })).ok, true);
  const pasted = await explorer.handle({ act: "paste" });
  assert.equal(pasted.ok, true);
  assert.deepEqual((await fs.readdir(dir)).sort(), ["notes (2).md", "notes.md"]);
});
