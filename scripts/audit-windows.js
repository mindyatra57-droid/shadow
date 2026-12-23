// Drives the three window apps the way Shadow does (through handle), and looks
// for the window on screen drifting away from what Shadow reports.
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
const terminal = require("../app/terminal-window");
const editor = require("../app/editor-window");
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const found = [];
const note = (name, got) => found.push({ name, got });
const same = (a, b) => Buffer.compare(a, b) === 0;

app.whenReady().then(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-files-"));
  const one = path.join(dir, "one");
  const two = path.join(dir, "two");
  fs.mkdirSync(one);
  fs.mkdirSync(two);
  fs.writeFileSync(path.join(one, "in-one.txt"), "one");
  fs.writeFileSync(path.join(two, "in-two.txt"), "two");
  fs.writeFileSync(path.join(dir, "big.log"), "x".repeat(8 * 1024 * 1024));
  fs.writeFileSync(path.join(dir, "code.js"), "const a = 1;\nconsole.log(a);\n");
  fs.writeFileSync(path.join(dir, "pic.png"), Buffer.from("89504e470d0a1a0a0000", "hex"));

  // ---- explorer: does the window follow Shadow?
  explorer.open(one);
  await wait(1800);
  const before = await explorer.capture();
  fs.writeFileSync("/tmp/audit/explorer-before.png", before);
  const moved = await explorer.handle({ act: "open", path: two });
  await wait(900);
  const after = await explorer.capture();
  fs.writeFileSync("/tmp/audit/explorer-after.png", after);
  note("explorer: handle(open two) reports", { dir: moved.dir, count: moved.count });
  note("explorer: page state after handle", await explorer.state());
  note("explorer: window pixels changed", !same(before, after));
  note("explorer: click a row from the old view", await explorer.apply({ act: "select", path: path.join(two, "in-two.txt") }));
  note("explorer: list from the page", await explorer.apply({ act: "list" }));

  // ---- terminal
  terminal.open(dir);
  await wait(1600);
  const tBefore = await terminal.capture();
  note("terminal: run echo", await terminal.handle({ act: "run", command: "echo hello-audit" }));
  await wait(700);
  const tAfter = await terminal.capture();
  fs.writeFileSync("/tmp/audit/terminal-after.png", tAfter);
  note("terminal: window pixels changed", !same(tBefore, tAfter));
  note("terminal: blocked command", await terminal.handle({ act: "run", command: "rm -rf /" }));
  note("terminal: shutdown", await terminal.handle({ act: "run", command: "shutdown -h now" }));
  note("terminal: encoded powershell", await terminal.handle({ act: "run", command: "powershell -enc SQBFAFgA" }));
  note("terminal: vssadmin", await terminal.handle({ act: "run", command: "vssadmin delete shadows /all /quiet" }));
  note("terminal: timeout", await terminal.handle({ act: "run", command: "sleep 30", seconds: 1 }));
  const slow = terminal.handle({ act: "run", command: "sleep 20" });
  await wait(600);
  note("terminal: stop", await terminal.handle({ act: "stop" }));
  note("terminal: slow ended", await slow);
  note("terminal: cd nowhere", await terminal.handle({ act: "cd", path: "/definitely/not/here" }));
  note("terminal: exit code", await terminal.handle({ act: "run", command: "exit 3" }));

  // ---- editor
  editor.open(path.join(dir, "code.js"));
  await wait(1600);
  note("editor: state", await editor.handle({ act: "state" }));
  note("editor: find", await editor.handle({ act: "find", text: "console" }));
  note("editor: find nothing", await editor.handle({ act: "find", text: "zzzz" }));
  note("editor: insert", await editor.handle({ act: "insert", text: "// added\n" }));
  note("editor: save", await editor.handle({ act: "save" }));
  note("editor: file after save", fs.readFileSync(path.join(dir, "code.js"), "utf8"));
  fs.writeFileSync(path.join(dir, "code.js"), "// changed outside\n");
  note("editor: external change", await editor.handle({ act: "state" }));
  note("editor: save over an outside change", await editor.handle({ act: "save" }));
  note("editor: file after overwrite", fs.readFileSync(path.join(dir, "code.js"), "utf8"));
  note("editor: open a PNG", await editor.handle({ act: "open", path: path.join(dir, "pic.png") }));
  note("editor: open a big log", await editor.handle({ act: "open", path: path.join(dir, "big.log") }));
  const eShot = await editor.capture();
  fs.writeFileSync("/tmp/audit/editor-big.png", eShot);

  console.log("AUDIT-JSON " + JSON.stringify({ found }));
  app.exit(0);
});
