// Shadow Cards, opened as a window and driven by name.
//
// The cards are the ones the app already keeps in memory (made by voice from a
// note, a page or a chapter), so the screen shows the same set. How each card
// has gone is kept beside the app's own data, one small file, so a session
// carries on after the window is closed.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const core = require("./cards-core");

let windowRef = null;
let store = null;
let onMake = null;

function ready() {
  return Boolean(windowRef && !windowRef.isDestroyed());
}

function progressFile() {
  return path.join(app.getPath("userData"), "cards-progress.json");
}

function history() {
  try {
    const data = JSON.parse(fs.readFileSync(progressFile(), "utf8"));
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

function writeHistory(next) {
  const file = progressFile();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = file + ".new";
    fs.writeFileSync(temp, JSON.stringify(next, null, 1), { mode: 0o600 });
    fs.renameSync(temp, file);
    return true;
  } catch {
    return false;
  }
}

function list() {
  if (!store) return [];
  return core.list(store.list("card", { limit: 500 }));
}

async function grade({ at = 0, right = false } = {}) {
  const next = core.remember(history(), at, right === true);
  writeHistory(next);
  return next;
}

async function call(script) {
  if (!ready()) throw Error("The cards screen is not open.");
  return windowRef.webContents.executeJavaScript(script, true);
}

function open(options = {}) {
  if (options.store) store = options.store;
  if (typeof options.onMake === "function") onMake = options.onMake;
  if (ready()) {
    windowRef.show();
    windowRef.focus();
    return windowRef;
  }
  windowRef = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 760,
    minHeight: 540,
    title: "Shadow Cards",
    backgroundColor: "#131220",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "study-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  windowRef.loadFile(path.join(__dirname, "cards.html"));
  windowRef.on("closed", () => {
    windowRef = null;
  });
  windowRef.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  windowRef.webContents.on("will-navigate", (event) => event.preventDefault());
  return windowRef;
}

async function show() {
  open();
  const payload = { act: "load", cards: list(), history: history() };
  for (let i = 0; i < 40; i++) {
    try {
      return await call("window.CARDS.apply(" + JSON.stringify(payload) + ")");
    } catch {
      await new Promise((done) => setTimeout(done, 100));
    }
  }
  throw Error("The cards screen did not come up.");
}

async function apply(command) {
  return call("window.CARDS.apply(" + JSON.stringify(command || {}) + ")");
}

async function controls() {
  return call("window.CARDS.controls()");
}

async function state() {
  return call("window.CARDS.state()");
}

async function capture() {
  if (!ready()) throw Error("The cards screen is not open.");
  const image = await windowRef.webContents.capturePage();
  return image.toPNG();
}

function close() {
  if (ready()) windowRef.close();
  windowRef = null;
}

module.exports = {
  open,
  show,
  list,
  grade,
  history,
  writeHistory,
  apply,
  controls,
  state,
  capture,
  close,
  ready,
  make: () => onMake,
};
