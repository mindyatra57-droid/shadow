// Shadow Notes, opened as a window and driven by name.
//
// The notes live in the app's own memory, the same folder the voice side writes
// to, so a note Shadow kept by voice is on this screen and a note written here
// can be found by asking. The page draws; this reads, saves, edits and deletes.
const { BrowserWindow } = require("electron");
const path = require("node:path");
const core = require("./notes-core");

let windowRef = null;
let store = null;

function ready() {
  return Boolean(windowRef && !windowRef.isDestroyed());
}

function list(query = "") {
  if (!store) return [];
  return core.search(store.list("note", { limit: 500 }), query);
}

async function save({ at = 0, title = "", text = "" } = {}) {
  if (!store) return { ok: false, reason: "The notes folder is not open." };
  const body = core.bodyOf(text);
  if (!body) return { ok: false, reason: "A note needs some words in it." };
  const name = core.titleOf(title, body);
  if (at) {
    const changed = store.amend("note", Number(at), { title: name, text: body });
    if (changed)
      return {
        ok: true,
        amended: true,
        at: changed.at,
        title: core.titleOf(changed.title, changed.text),
        text: changed.text,
        notes: list(),
      };
  }
  const record = store.add("note", { title: name, text: body, tags: [], source: "notes screen" });
  return { ok: true, amended: false, at: record.at, title: name, text: body, notes: list() };
}

function remove(at) {
  if (!store) return { ok: false, reason: "The notes folder is not open." };
  const gone = store.remove("note", Number(at) || 0);
  return gone
    ? { ok: true, notes: list() }
    : { ok: false, reason: "That note was not there to delete." };
}

async function call(script) {
  if (!ready()) throw Error("The notes screen is not open.");
  return windowRef.webContents.executeJavaScript(script, true);
}

function open(options = {}) {
  if (options.store) store = options.store;
  if (ready()) {
    windowRef.show();
    windowRef.focus();
    return windowRef;
  }
  windowRef = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 780,
    minHeight: 520,
    title: "Shadow Notes",
    backgroundColor: "#14131c",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "study-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  windowRef.loadFile(path.join(__dirname, "notes.html"));
  windowRef.on("closed", () => {
    windowRef = null;
  });
  windowRef.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  windowRef.webContents.on("will-navigate", (event) => event.preventDefault());
  return windowRef;
}

async function show() {
  open();
  for (let i = 0; i < 40; i++) {
    try {
      return await call(
        "window.NOTES.apply(" + JSON.stringify({ act: "load", notes: list(), query: "" }) + ")",
      );
    } catch {
      await new Promise((done) => setTimeout(done, 100));
    }
  }
  throw Error("The notes screen did not come up.");
}

async function apply(command) {
  return call("window.NOTES.apply(" + JSON.stringify(command || {}) + ")");
}

async function controls() {
  return call("window.NOTES.controls()");
}

async function state() {
  return call("window.NOTES.state()");
}

async function capture() {
  if (!ready()) throw Error("The notes screen is not open.");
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
  save,
  remove,
  apply,
  controls,
  state,
  capture,
  close,
  ready,
};
