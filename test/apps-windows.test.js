// The three apps over real files and a real shell. The window is not here, so
// every call goes straight to the work: the same code the window's buttons use.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const explorer = require("../app/explorer-window");
const terminal = require("../app/terminal-window");
const editor = require("../app/editor-window");

async function workspace() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "shadow-apps-"));
  return dir;
}

async function put(dir, name, body = "x") {
  const file = path.join(dir, name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, body);
  return file;
}

const names = (answer) => answer.listing.rows.map((row) => row.name);

test("a folder is listed with folders first, and the summary counts it", async () => {
  explorer.reset();
  const dir = await workspace();
  await put(dir, "b.txt", "hello");
  await put(dir, "a.txt", "hello");
  await fs.mkdir(path.join(dir, "folder"));
  const answer = await explorer.handle({ act: "open", path: dir });
  assert.equal(answer.ok, true);
  assert.deepEqual(names(answer), ["folder", "a.txt", "b.txt"]);
  assert.match(answer.listing.summary, /3 items · 1 folder · 2 files/);
  assert.equal(answer.listing.rows[0].kind, "folder");
  assert.equal(answer.listing.rows[1].kind, "document");
});

test("opening a folder from a file goes into it, and up comes back", async () => {
  explorer.reset();
  const dir = await workspace();
  await fs.mkdir(path.join(dir, "inner"));
  await explorer.handle({ act: "open", path: dir });
  const inside = await explorer.handle({ act: "open", path: path.join(dir, "inner") });
  assert.equal(inside.listing.dir, path.join(dir, "inner"));
  const up = await explorer.handle({ act: "up" });
  assert.equal(up.listing.dir, dir);
});

test("a copy is pasted beside the original with a number, never over it", async () => {
  explorer.reset();
  const dir = await workspace();
  const file = await put(dir, "report.txt", "first");
  await explorer.handle({ act: "open", path: dir });
  await explorer.handle({ act: "copy", path: file });
  const pasted = await explorer.handle({ act: "paste" });
  assert.equal(pasted.ok, true);
  assert.equal(pasted.done[0], "report (2).txt");
  assert.equal(await fs.readFile(file, "utf8"), "first");
  assert.equal(await fs.readFile(path.join(dir, "report (2).txt"), "utf8"), "first");
  // The clipboard still holds it, so a second paste makes a third copy.
  const again = await explorer.handle({ act: "paste" });
  assert.equal(again.done[0], "report (3).txt");
});

test("a cut is moved, not copied, and the clipboard empties", async () => {
  explorer.reset();
  const dir = await workspace();
  const target = path.join(dir, "target");
  await fs.mkdir(target);
  const file = await put(dir, "move-me.txt", "hello");
  await explorer.handle({ act: "open", path: dir });
  await explorer.handle({ act: "cut", path: file });
  const answer = await explorer.handle({ act: "paste", path: target });
  assert.equal(answer.ok, true);
  assert.equal(await fs.readFile(path.join(target, "move-me.txt"), "utf8"), "hello");
  assert.equal(await fs.stat(file).catch(() => null), null);
  assert.equal(answer.listing.clipboard, null);
});

test("a folder cannot be pasted inside itself", async () => {
  explorer.reset();
  const dir = await workspace();
  const inner = path.join(dir, "inner");
  await fs.mkdir(inner);
  await explorer.handle({ act: "open", path: dir });
  await explorer.handle({ act: "cut", path: inner });
  const answer = await explorer.handle({ act: "paste", path: path.join(inner, "") });
  assert.equal(answer.ok, false);
  assert.match(answer.reason, /inside itself/);
});

test("a rename changes the name, and refuses one that is already there", async () => {
  explorer.reset();
  const dir = await workspace();
  const file = await put(dir, "old.txt", "hello");
  await put(dir, "taken.txt", "other");
  await explorer.handle({ act: "open", path: dir });
  const renamed = await explorer.handle({ act: "rename", path: file, text: "new.txt" });
  assert.equal(renamed.ok, true);
  assert.equal(await fs.readFile(path.join(dir, "new.txt"), "utf8"), "hello");
  const refused = await explorer.handle({
    act: "rename",
    path: path.join(dir, "new.txt"),
    text: "taken.txt",
  });
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /already something called/);
  const bad = await explorer.handle({ act: "rename", path: path.join(dir, "new.txt"), text: "a/b" });
  assert.equal(bad.ok, false);
  assert.match(bad.reason, /cannot hold/);
});

test("a new folder gets a second name when the first one is taken", async () => {
  explorer.reset();
  const dir = await workspace();
  await explorer.handle({ act: "open", path: dir });
  const first = await explorer.handle({ act: "newFolder", text: "New folder" });
  assert.equal(first.ok, true);
  const second = await explorer.handle({ act: "newFolder", text: "New folder" });
  assert.equal(second.path, path.join(dir, "New folder (2)"));
  assert.ok(await fs.stat(path.join(dir, "New folder")));
});

test("deleting waits for the person, and nothing is gone while it waits", async () => {
  explorer.reset();
  const dir = await workspace();
  const file = await put(dir, "throw-me.txt", "hello");
  await explorer.handle({ act: "open", path: dir });
  const asked = await explorer.handle({ act: "delete", path: file });
  assert.equal(asked.ok, true);
  assert.equal(asked.waiting, true);
  assert.match(asked.question, /Recycle Bin/);
  assert.ok(await fs.stat(file));
  assert.equal(asked.listing.pending.path, file);
  const cancelled = await explorer.handle({ act: "cancel" });
  assert.equal(cancelled.cancelled, true);
  assert.ok(await fs.stat(file));
});

test("a permanent delete, once approved, is gone", async () => {
  explorer.reset();
  const dir = await workspace();
  const file = await put(dir, "throw-me.txt", "hello");
  await explorer.handle({ act: "open", path: dir });
  const asked = await explorer.handle({ act: "delete", path: file, permanent: true });
  assert.match(asked.question, /for good/);
  const done = await explorer.handle({ act: "approve" });
  assert.equal(done.ok, true);
  assert.equal(await fs.stat(file).catch(() => null), null);
});

test("searching and sorting change what is shown, not what is on the disk", async () => {
  explorer.reset();
  const dir = await workspace();
  await put(dir, "big.txt", "x".repeat(100));
  await put(dir, "small.txt", "x");
  await explorer.handle({ act: "open", path: dir });
  const found = await explorer.handle({ act: "search", text: "big" });
  assert.equal(found.showing, 1);
  assert.equal(found.listing.showing[0].name, "big.txt");
  assert.equal(found.listing.rows.length, 2);
  const sorted = await explorer.handle({ act: "sort", text: "size" });
  assert.deepEqual(
    sorted.listing.rows.map((row) => row.name),
    ["small.txt", "big.txt"],
  );
});

test("opening a program asks first, and opening a document does not", async () => {
  explorer.reset();
  const dir = await workspace();
  const program = await put(dir, "setup.exe", "not really a program");
  const document = await put(dir, "notes.txt", "hello");
  await explorer.handle({ act: "open", path: dir });
  const asked = await explorer.handle({ act: "openFile", path: program });
  assert.equal(asked.ok, true);
  assert.equal(asked.waiting, true);
  assert.match(asked.question, /Run "setup\.exe"/);
  assert.equal(asked.listing.pending.kind, "open");
  // A document is handed to the app the system has for it, which needs a
  // window and a desktop: without one it says so instead of pretending.
  const notAsked = await explorer.handle({ act: "openFile", path: document });
  assert.equal(notAsked.waiting, undefined);
  assert.equal(notAsked.ok, false);
  assert.match(notAsked.reason, /needs the window/);
});

test("a bare name means the file in the folder on screen", async () => {
  explorer.reset();
  const dir = await workspace();
  await put(dir, "notes.md", "hello");
  await explorer.handle({ act: "open", path: dir });
  const picked = await explorer.handle({ act: "select", text: "notes.md" });
  assert.equal(picked.ok, true);
  assert.equal(picked.selected, path.join(dir, "notes.md"));
  const copied = await explorer.handle({ act: "copy", text: "notes.md" });
  assert.equal(copied.copied, "notes.md");
  const inside = await explorer.handle({ act: "open", path: "." });
  assert.equal(inside.listing.dir, dir);
});

test("a folder that is not there says so instead of showing nothing", async () => {
  explorer.reset();
  const answer = await explorer.handle({ act: "open", path: "/no/such/folder/at/all" });
  assert.equal(answer.ok, false);
  assert.match(answer.reason, /no folder at/);
});

test("a command runs and its output comes back", async () => {
  terminal.reset();
  const dir = await workspace();
  await terminal.handle({ act: "open", path: dir });
  const answer = await terminal.handle({ act: "run", command: "echo shadow-works" });
  assert.equal(answer.ok, true);
  assert.equal(answer.code, 0);
  assert.match(answer.output, /shadow-works/);
  assert.match(answer.text, /^Done in /);
  assert.equal(answer.listing.running, false);
});

test("a command that deletes waits, and does not run", async () => {
  terminal.reset();
  const dir = await workspace();
  const file = await put(dir, "keep.txt", "hello");
  await terminal.handle({ act: "open", path: dir });
  const asked = await terminal.handle({ act: "run", command: "rm keep.txt" });
  assert.equal(asked.ok, true);
  assert.equal(asked.waiting, true);
  assert.match(asked.question, /deletes files/);
  assert.ok(await fs.stat(file), "the file is still there");
  const cancelled = await terminal.handle({ act: "cancel" });
  assert.equal(cancelled.cancelled, true);
  assert.ok(await fs.stat(file));
});

test("the terminal moves to the folder it is told, and runs there", async () => {
  terminal.reset();
  const dir = await workspace();
  await put(dir, "here.txt", "hello");
  const moved = await terminal.handle({ act: "cd", path: dir });
  assert.equal(moved.ok, true);
  const answer = await terminal.handle({ act: "run", command: "ls" });
  assert.match(answer.output, /here\.txt/);
  assert.match(answer.listing.prompt, /\$/);
});

test("clearing the terminal empties what it shows and nothing else", async () => {
  terminal.reset();
  const dir = await workspace();
  await terminal.handle({ act: "open", path: dir });
  await terminal.handle({ act: "run", command: "echo one" });
  const cleared = await terminal.handle({ act: "clear" });
  assert.equal(cleared.ok, true);
  assert.equal(cleared.listing.output, "");
});

test("a file opens with its language and its lines", async () => {
  editor.reset();
  const dir = await workspace();
  const file = await put(dir, "app.js", "const a = 1;\nconsole.log(a);\n");
  const answer = await editor.handle({ act: "open", path: file });
  assert.equal(answer.ok, true);
  assert.equal(answer.language, "javascript");
  assert.equal(answer.lines, 3);
  assert.match(answer.text, /const a = 1;/);
});

test("saving writes what the window is holding", async () => {
  editor.reset();
  const dir = await workspace();
  const file = await put(dir, "notes.txt", "before");
  await editor.handle({ act: "open", path: file });
  const saved = await editor.handle({ act: "save", text: "after" });
  assert.equal(saved.ok, true);
  assert.equal(await fs.readFile(file, "utf8"), "after");
});

test("editing a Windows file does not rewrite its line endings", async () => {
  editor.reset();
  const dir = await workspace();
  const file = path.join(dir, "windows.txt");
  await fs.writeFile(file, "one\r\ntwo\r\n");
  const opened = await editor.handle({ act: "open", path: file });
  assert.equal(opened.text, "one\ntwo\n");
  const saved = await editor.handle({ act: "save", text: "one\ntwo\nthree\n" });
  assert.equal(saved.ok, true);
  assert.equal(await fs.readFile(file, "utf8"), "one\r\ntwo\r\nthree\r\n");
});

test("a file changed on disk is not overwritten without a yes", async () => {
  editor.reset();
  const dir = await workspace();
  const file = await put(dir, "shared.txt", "one");
  await editor.handle({ act: "open", path: file });
  // Someone else writes a longer version while it is open.
  await fs.writeFile(file, "someone else wrote this");
  const refused = await editor.handle({ act: "save", text: "mine" });
  assert.equal(refused.ok, false);
  assert.equal(refused.needsOverwrite, true);
  assert.match(refused.reason, /changed on disk/);
  assert.equal(await fs.readFile(file, "utf8"), "someone else wrote this");
  const forced = await editor.handle({ act: "save", text: "mine", overwrite: true });
  assert.equal(forced.ok, true);
  assert.equal(await fs.readFile(file, "utf8"), "mine");
});

test("a file deleted under the window is not silently written back", async () => {
  editor.reset();
  const dir = await workspace();
  const file = await put(dir, "gone.txt", "one");
  await editor.handle({ act: "open", path: file });
  await fs.rm(file);
  const refused = await editor.handle({ act: "save", text: "mine" });
  assert.equal(refused.ok, false);
  assert.equal(refused.needsOverwrite, true);
  assert.match(refused.reason, /was deleted since it was opened/);
  assert.equal(await fs.access(file).then(() => true, () => false), false);
  const forced = await editor.handle({ act: "save", text: "mine", overwrite: true });
  assert.equal(forced.ok, true);
  assert.equal(await fs.readFile(file, "utf8"), "mine");
});

test("opening with no file named says which file to open", async () => {
  editor.reset();
  const answer = await editor.handle({ act: "open" });
  assert.equal(answer.ok, false);
  assert.match(answer.reason, /Say which file to open/);
});

test("a picture is refused with a sentence, and so is a file that is too big", async () => {
  editor.reset();
  const dir = await workspace();
  const picture = await put(dir, "photo.png", "not really a picture");
  const refused = await editor.handle({ act: "open", path: picture });
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /not text/);
  const huge = await put(dir, "huge.txt", "x".repeat(2_000_001));
  const big = await editor.handle({ act: "open", path: huge });
  assert.equal(big.ok, false);
  assert.match(big.reason, /too big/);
  const missing = await editor.handle({ act: "open", path: path.join(dir, "nothing.txt") });
  assert.match(missing.reason, /no file at/);
});
