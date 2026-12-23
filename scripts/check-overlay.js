// The marks Shadow draws on the screen: a label, a box, a line, and clearing.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
// Screenshots land here; the folder is made rather than assumed, so the
// check runs on a machine that has never run it before.
fs.mkdirSync("/tmp/audit", { recursive: true });

app.commandLine.appendSwitch("no-sandbox");
app.disableHardwareAcceleration();
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "shadow-overlay-")));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const preload = path.join(os.tmpdir(), "overlay-preload.js");
  fs.writeFileSync(
    preload,
    `const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("sky", {
  on: (name, fn) => ipcRenderer.on(name, (_e, ...args) => fn(...args)),
  send: () => {},
});`,
  );
  const win = new BrowserWindow({
    width: 800,
    height: 600,
    show: true,
    transparent: true,
    frame: false,
    webPreferences: { preload, sandbox: false, contextIsolation: true },
  });
  await win.loadFile(path.join(__dirname, "..", "app", "overlay.html"));
  await wait(500);
  const out = {};
  const mark = (step) => win.webContents.send("mark", step);
  mark({ action: "label", x: 100, y: 100, text: "Click Save" });
  mark({ action: "box", x: 200, y: 200, w: 150, h: 80 });
  mark({ action: "line", x: 300, y: 300, w: 120, h: 60 });
  await wait(400);
  out.marks = await win.webContents.executeJavaScript(
    "[...document.querySelectorAll('.mark')].map(n => n.className)",
  );
  out.labelText = await win.webContents.executeJavaScript(
    "document.querySelector('.mark.label') ? document.querySelector('.mark.label').textContent.trim() : null",
  );
  out.svgLines = await win.webContents.executeJavaScript("document.querySelectorAll('svg line').length");
  fs.writeFileSync("/tmp/audit/overlay.png", (await win.webContents.capturePage()).toPNG());
  win.webContents.send("clear");
  await wait(300);
  out.afterClear = await win.webContents.executeJavaScript("document.querySelectorAll('.mark').length");
  console.log("AUDIT-JSON " + JSON.stringify(out));
  app.exit(0);
});
