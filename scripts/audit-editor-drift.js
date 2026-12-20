const { app } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
app.commandLine.appendSwitch("no-sandbox");
app.disableHardwareAcceleration();
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "shadow-audit-")));
const editor = require("../app/editor-window");
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const found = [];
const note = (name, got) => found.push({ name, got });
const guard = (p, ms = 6000) =>
  Promise.race([p, new Promise((r) => setTimeout(() => r({ ok: false, reason: "timeout in audit" }), ms))]);

app.whenReady().then(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-editor-"));
  const a = path.join(dir, "a.txt");
  const b = path.join(dir, "b.txt");
  fs.writeFileSync(a, "this is A\n");
  fs.writeFileSync(b, "this is B\n");
  editor.open(a);
  await wait(1500);
  note("shadow opens B", await guard(editor.handle({ act: "open", path: b })));
  await wait(500);
  note("window text after that", await guard(editor.call("document.getElementById('text').value")));
  note("shadow save (no text)", await guard(editor.handle({ act: "save" })));
  note("A on disk", fs.readFileSync(a, "utf8"));
  note("B on disk", fs.readFileSync(b, "utf8"));
  console.log(JSON.stringify({ found }, null, 1));
  app.exit(0);
});
