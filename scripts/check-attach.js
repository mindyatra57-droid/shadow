// The + button in the ask bar: pick two files, see the chips, take one off, and
// send - checking that the paths go with the words.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

app.commandLine.appendSwitch("no-sandbox");
app.disableHardwareAcceleration();
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "shadow-attach-")));

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const sent = [];

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 520,
    height: 140,
    show: true,
    backgroundColor: "#111318",
    webPreferences: {
      preload: "/tmp/audit/bar-preload.js",
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const { ipcMain } = require("electron");
  ipcMain.on("audit:call", (event, name, args) => sent.push([name, ...args]));
  await win.loadFile(path.join(__dirname, "..", "app", "bar.html"));
  await wait(900);
  const run = (script) => win.webContents.executeJavaScript(script, true);

  const out = {};
  out.buttonExists = await run("Boolean(document.getElementById('attach'))");
  out.beforeChipsHidden = await run("document.getElementById('chips').hidden");
  await run("document.getElementById('attach').click()");
  await wait(500);
  out.chips = await run("[...document.querySelectorAll('#chips .chip span')].map(n=>n.textContent)");
  out.chipsHidden = await run("document.getElementById('chips').hidden");
  fs.writeFileSync("/tmp/audit/attach-chips.png", (await win.webContents.capturePage()).toPNG());
  await run("document.querySelector('#chips .chip').click()");
  await wait(300);
  out.afterRemove = await run("[...document.querySelectorAll('#chips .chip span')].map(n=>n.textContent)");
  await run("document.getElementById('prompt').value = 'yeh main cheez hai jisko check karna hai'");
  await run("document.getElementById('command').requestSubmit()");
  await wait(600);
  out.sent = sent.filter((call) => call[0] === "command");
  out.promptAfter = await run("document.getElementById('prompt').value");
  // The copy-error action the bar offers when something fails.
  await run("window.sky.fire('ui', 'copyError', { path: '/tmp/audit/last-error.txt' })");
  await wait(400);
  await run("window.sky.fire('ui', 'secret', { mode: 'set' })");
  await wait(300);
  out.secretPlaceholder = await run("document.getElementById('prompt').placeholder");
  out.copyError = await run(
    "(document.getElementById('words') && document.getElementById('words').textContent) || ''",
  );
  out.chipsAfter = await run("document.getElementById('chips').hidden");
  console.log("AUDIT-JSON " + JSON.stringify(out));
  app.exit(0);
});
