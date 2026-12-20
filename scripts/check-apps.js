// Opens each of Shadow's three apps in a real window, drives it the way Shadow
// does, and photographs what the screen shows. Run:
//   xvfb-run -a node_modules/.bin/electron scripts/check-apps.js
const { app } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

app.commandLine.appendSwitch("no-sandbox");
app.disableHardwareAcceleration();

const out = process.env.APPS_OUT || "/tmp/apps";
fs.mkdirSync(out, { recursive: true });

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const shot = (name, bytes) => {
  fs.writeFileSync(path.join(out, name), bytes);
  console.log("shot:", name, bytes.length, "bytes");
};

async function until(check, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const answer = await check();
      if (answer) return answer;
    } catch {}
    await wait(250);
  }
  throw Error("the window never became ready");
}

function sampleFolder() {
  const dir = path.join(os.tmpdir(), "shadow-files-demo");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "Projects"), { recursive: true });
  fs.mkdirSync(path.join(dir, "Photos"), { recursive: true });
  const files = {
    "notes.md": "# Shadow\n\nA note about the build.\n",
    "report.pdf": "%PDF-1.4 not really\n",
    "app.js": "const a = 1;\n",
    "photo.png": "not really a picture\n",
    "budget.xlsx": "not really a sheet\n",
    "holiday.jpg": "not really a photo\n",
    "setup.exe": "not really a program\n",
    "readme.txt": "hello\n",
  };
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  fs.writeFileSync(path.join(dir, "Projects", "shadow.js"), "console.log('shadow');\n");
  return dir;
}

function sampleCode() {
  const file = path.join(os.tmpdir(), "shadow-editor-demo.js");
  fs.writeFileSync(
    file,
    [
      "// Shadow Editor: a file, coloured by what each part of it is.",
      "const fs = require('node:fs/promises');",
      "",
      "const MAX_BYTES = 2_000_000;",
      "",
      "async function open(target) {",
      "  const stat = await fs.stat(target).catch(() => null);",
      "  if (!stat) return { ok: false, reason: 'There is no file at ' + target };",
      "  if (stat.size > MAX_BYTES) return { ok: false, reason: 'Too big to edit.' };",
      "  return { ok: true, text: await fs.readFile(target, 'utf8'), lines: 240 };",
      "}",
      "",
      "module.exports = { open, MAX_BYTES };",
    ].join("\n"),
  );
  return file;
}

app.whenReady().then(async () => {
  const explorer = require("../app/explorer-window");
  const terminal = require("../app/terminal-window");
  const editor = require("../app/editor-window");
  const dir = sampleFolder();
  try {
    // ---- Files -------------------------------------------------------------
    explorer.open(dir);
    const listing = await until(() => explorer.controls().then((list) => (list.length ? list : null)));
    console.log("files controls:", listing.length, listing.slice(0, 8).map((c) => c.act).join(","));
    await wait(600);
    shot("files.png", await explorer.capture());

    const picked = await explorer.apply({ act: "select", path: path.join(dir, "notes.md") });
    console.log("select:", JSON.stringify({ ok: picked.ok, selected: picked.listing?.selected }));
    await wait(300);
    shot("files-selected.png", await explorer.capture());

    // The question before a deletion, on screen.
    const asked = await explorer.apply({ act: "delete", path: path.join(dir, "notes.md") });
    console.log("delete asked:", JSON.stringify({ waiting: asked.waiting, question: asked.question }));
    await wait(400);
    shot("files-delete.png", await explorer.capture());
    await explorer.apply({ act: "cancel" });
    await wait(200);

    // A program is not a document: it asks before it runs.
    const runAsked = await explorer.apply({ act: "openFile", path: path.join(dir, "setup.exe") });
    console.log("run asked:", JSON.stringify({ waiting: runAsked.waiting, question: runAsked.question }));
    await wait(400);
    shot("files-run.png", await explorer.capture());
    await explorer.apply({ act: "cancel" });
    await wait(200);

    // ---- Terminal ----------------------------------------------------------
    terminal.open(dir);
    await until(() => terminal.controls().then((list) => (list.length ? list : null)));
    await wait(400);
    const ran = await terminal.apply({ act: "run", command: "ls -la" });
    console.log("terminal run:", JSON.stringify({ ok: ran.ok, code: ran.code }));
    await wait(600);
    shot("terminal.png", await terminal.capture());

    const risky = await terminal.apply({ act: "run", command: "rm -rf Projects" });
    console.log("terminal asked:", JSON.stringify({ waiting: risky.waiting, question: risky.question }));
    await wait(400);
    shot("terminal-ask.png", await terminal.capture());
    await terminal.apply({ act: "cancel" });

    // ---- Editor ------------------------------------------------------------
    const code = sampleCode();
    editor.open(code);
    await until(() => editor.controls().then((list) => (list.length ? list : null)));
    await wait(700);
    const state = await editor.state();
    console.log("editor:", JSON.stringify({ name: state.name, language: state.language, lines: state.lines, dirty: state.dirty }));
    shot("editor.png", await editor.capture());

    const typed = await editor.apply({ act: "insert", text: "\n// typed by Shadow\n" });
    console.log("editor insert:", JSON.stringify({ ok: typed.ok, at: typed.at }));
    await wait(300);
    shot("editor-typed.png", await editor.capture());

    const found = await editor.apply({ act: "find", text: "MAX_BYTES" });
    console.log("editor find:", JSON.stringify(found));
    await wait(300);
    shot("editor-find.png", await editor.capture());

    // Back to what was on disk, so the check leaves nothing changed.
    await editor.apply({ act: "reload" });
    console.log("done");
  } catch (error) {
    console.error("FAILED:", error && error.stack ? error.stack : error);
    process.exitCode = 1;
  } finally {
    setTimeout(() => app.quit(), 500);
  }
});
