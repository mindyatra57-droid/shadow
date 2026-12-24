// The offline model button, at the top next to Update, in four states.
// Run: xvfb-run -a node_modules/.bin/electron scripts/check-offline-ui.js
const { app, BrowserWindow, ipcMain } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

app.commandLine.appendSwitch("no-sandbox");
app.disableHardwareAcceleration();
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "shadow-offline-")));

const out = process.env.OFFLINE_OUT || "/tmp/offline";
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

app.whenReady().then(async () => {
  const state = {
    version: "1.2.0",
    packaged: true,
    update: { phase: "idle" },
    offline: { supported: true, state: "idle", done: 0, total: 1926804800, storage: 40, needs: { memory: 8, storage: 3 } },
    signIns: [],
    signInsAvailable: true,
    language: "en",
    languages: [{ code: "en", name: "English" }],
    wake: "off",
  };
  const w = new BrowserWindow({
    show: false,
    width: 980,
    height: 720,
    webPreferences: {
      preload: path.resolve("app/shadow-preload.js"),
      sandbox: true,
      contextIsolation: true,
    },
  });
  ipcMain.handle("shadow:action", (_, op, data) => {
    if (op === "onDevice") {
      if (data === "download") state.offline = { ...state.offline, state: "getting", done: 300000000 };
      if (data === "cancel") state.offline = { ...state.offline, state: "idle", done: 0 };
    }
    if (op === "state") return state;
    return state;
  });
  await w.loadFile(path.resolve("app/shadow.html"));
  const run = (code) => w.webContents.executeJavaScript(code);
  await wait(400);
  const read = () =>
    run('document.querySelector("#offlineModel").innerText + " | " + document.querySelector("#offlineModel").title');
  console.log("idle:", await read());
  await run('document.querySelector("#offlineModel").click()');
  await wait(600);
  console.log("getting:", await read());
  state.offline = { ...state.offline, state: "ready", done: state.offline.total };
  await run('document.querySelector("#offlineModel").click()');
  await wait(400);
  await run('window.dispatchEvent(new Event("focus"))');
  console.log("ready:", await read());
  const shot = await w.webContents.capturePage();
  fs.writeFileSync(path.join(out, "header.png"), shot.toPNG());
  // The whole dashboard, at the top where the button sits.
  const full = await w.capturePage();
  fs.writeFileSync(path.join(out, "dashboard.png"), full.toPNG());
  console.log("shot:", shot.getSize());
  setTimeout(() => app.quit(), 200);
});
