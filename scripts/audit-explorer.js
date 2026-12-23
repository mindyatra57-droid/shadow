// Drives the file explorer the way Shadow does, on a real folder, looking for
// anything that answers wrongly rather than only that it works.
const { app } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
// Screenshots land here; the folder is made rather than assumed, so the
// check runs on a machine that has never run it before.
fs.mkdirSync("/tmp/audit", { recursive: true });

app.commandLine.appendSwitch("no-sandbox");
app.disableHardwareAcceleration();
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "shadow-audit-")));

const explorer = require("../app/explorer-window");
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const found = [];
const note = (name, got) => found.push({ name, got });

app.whenReady().then(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-files-"));
  fs.writeFileSync(path.join(dir, "alpha.txt"), "hello alpha");
  fs.writeFileSync(path.join(dir, "beta.txt"), "hello beta");
  fs.writeFileSync(path.join(dir, "big.bin"), Buffer.alloc(5 * 1024 * 1024, 1));
  fs.writeFileSync(path.join(dir, "run.sh"), "#!/bin/sh\necho hi\n");
  fs.chmodSync(path.join(dir, "run.sh"), 0o755);
  fs.writeFileSync(path.join(dir, "shortcut.lnk"), "not really a shortcut");
  fs.writeFileSync(path.join(dir, "notes.py"), "print(1)\n");
  fs.mkdirSync(path.join(dir, "sub"));
  fs.writeFileSync(path.join(dir, "sub", "inner.txt"), "inner");

  explorer.open(dir);
  await wait(1600);

  note("list", await explorer.handle({ act: "list" }));
  note("state after open", await explorer.state());

  note("sort by size", await explorer.handle({ act: "sort", text: "size" }));
  note("search 'alpha'", await explorer.handle({ act: "search", text: "alpha" }));
  note("search nothing", await explorer.handle({ act: "search", text: "" }));

  const alpha = path.join(dir, "alpha.txt");
  note("select alpha", await explorer.handle({ act: "select", path: alpha }));
  note("copy alpha", await explorer.handle({ act: "copy" }));
  note("paste twice", [
    await explorer.handle({ act: "paste" }),
    await explorer.handle({ act: "paste" }),
  ]);
  note("names after paste", fs.readdirSync(dir).sort());

  note("rename alpha -> gamma.txt", await explorer.handle({ act: "rename", path: alpha, text: "gamma.txt" }));
  note("rename to an illegal name", await explorer.handle({ act: "rename", path: path.join(dir, "gamma.txt"), text: "bad:name" }));
  note("rename onto an existing name", await explorer.handle({ act: "rename", path: path.join(dir, "gamma.txt"), text: "beta.txt" }));
  note("names after rename", fs.readdirSync(dir).sort());

  note("delete without confirming", await explorer.handle({ act: "delete", path: path.join(dir, "beta.txt") }));
  note("cancel delete", await explorer.handle({ act: "cancel" }));
  note("beta still there", fs.existsSync(path.join(dir, "beta.txt")));
  note("delete then confirm", [
    await explorer.handle({ act: "delete", path: path.join(dir, "beta.txt") }),
    await explorer.handle({ act: "approve" }),
  ]);
  note("beta gone", fs.existsSync(path.join(dir, "beta.txt")));

  note("delete a full folder", await explorer.handle({ act: "delete", path: path.join(dir, "sub") }));
  note("folder question", (await explorer.state()).pending || (await explorer.state()));
  await explorer.handle({ act: "cancel" });

  note("open sub", await explorer.handle({ act: "open", path: path.join(dir, "sub") }));
  note("state in sub", await explorer.state());
  note("up", await explorer.handle({ act: "up" }));
  note("refresh", await explorer.handle({ act: "refresh" }));
  note("home", await explorer.handle({ act: "home" }));

  note("open a .sh", await explorer.handle({ act: "openFile", path: path.join(dir, "run.sh") }));
  note("open a .py", await explorer.handle({ act: "openFile", path: path.join(dir, "notes.py") }));
  note("open a .lnk", await explorer.handle({ act: "openFile", path: path.join(dir, "shortcut.lnk") }));
  note("cancel open", await explorer.handle({ act: "cancel" }));

  note("new folder", await explorer.handle({ act: "newFolder", text: "made here" }));
  note("new folder illegal", await explorer.handle({ act: "newFolder", text: "a/b" }));
  note("cut then paste into sub", [
    await explorer.handle({ act: "cut", path: path.join(dir, "alpha (2).txt") }),
    await explorer.handle({ act: "open", path: path.join(dir, "sub") }),
    await explorer.handle({ act: "paste" }),
  ]);
  note("sub listing", fs.readdirSync(path.join(dir, "sub")).sort());

  const shot = "/tmp/audit/explorer.png";
  fs.writeFileSync(shot, await explorer.capture());
  console.log("AUDIT-JSON " + JSON.stringify({ found, shot, dir }));
  app.exit(0);
});
