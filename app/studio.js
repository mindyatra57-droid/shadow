// Shadow's own drawing app, opened as a window and driven by name.
//
// The window is a real app: a person can draw in it. Shadow drives it through
// the same controls it shows (window.STUDIO.apply), so there is no clicking at
// a guess and no coordinate that drifts when the window moves. A stroke Shadow
// draws is a stroke on the canvas, and a save is a PNG on the Desktop.
const { app, BrowserWindow, ipcMain, shell } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const core = require("./paint-core");

let windowRef = null;
let wired = false;

function desktop() {
  try {
    return app.getPath("desktop");
  } catch {
    return app.getPath("pictures");
  }
}

async function writePNG(dataUrl) {
  const text = String(dataUrl || "");
  const prefix = "data:image/png;base64,";
  if (!text.startsWith(prefix)) throw Error("The canvas did not send a picture.");
  const bytes = Buffer.from(text.slice(prefix.length), "base64");
  if (bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a")
    throw Error("That is not a PNG.");
  const file = path.join(desktop(), core.fileName());
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, bytes, { mode: 0o644 });
  return { ok: true, path: file, bytes: bytes.length };
}

function wire() {
  if (wired) return;
  wired = true;
  // The page's own Save button comes through here.
  ipcMain.handle("studio:save", async (event, dataUrl) => {
    try {
      const answer = await writePNG(dataUrl);
      if (windowRef && !windowRef.isDestroyed())
        windowRef.webContents.send("studio:saved", answer.path);
      return answer;
    } catch (error) {
      return { ok: false, reason: error.message };
    }
  });
}

function open() {
  wire();
  if (windowRef && !windowRef.isDestroyed()) {
    windowRef.show();
    windowRef.focus();
    return windowRef;
  }
  windowRef = new BrowserWindow({
    width: 1480,
    height: 980,
    minWidth: 900,
    minHeight: 620,
    title: "Shadow Studio",
    backgroundColor: "#ecebe6",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "studio-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  windowRef.loadFile(path.join(__dirname, "paint.html"));
  windowRef.on("closed", () => {
    windowRef = null;
  });
  // A drawing app never navigates anywhere.
  windowRef.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  windowRef.webContents.on("will-navigate", (event) => event.preventDefault());
  return windowRef;
}

function ready() {
  return Boolean(windowRef && !windowRef.isDestroyed());
}

async function call(script) {
  if (!ready()) throw Error("The drawing app is not open.");
  return windowRef.webContents.executeJavaScript(script, true);
}

// Every action goes through the page's own switch, so the app behaves the same
// for a hand and for Shadow.
async function apply(command) {
  const safe = JSON.stringify(command || {});
  const answer = await call("window.STUDIO.apply(" + safe + ")");
  return answer;
}

async function controls() {
  return call("window.STUDIO.controls()");
}

async function state() {
  return call("window.STUDIO.state()");
}

async function snapshot() {
  return call("document.getElementById('canvas').toDataURL('image/png')");
}

// The window as it looks, for checking a drawing actually landed on the page.
async function capture() {
  if (!ready()) throw Error("The drawing app is not open.");
  const image = await windowRef.webContents.capturePage();
  return image.toPNG();
}

async function save() {
  open();
  const dataUrl = await snapshot();
  return writePNG(dataUrl);
}

function close() {
  if (windowRef && !windowRef.isDestroyed()) windowRef.close();
  windowRef = null;
}

module.exports = { open, close, apply, controls, state, snapshot, capture, save, ready, writePNG };
