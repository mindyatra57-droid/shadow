// Shadow Editor, opened as a window and driven by name.
//
// It opens a text file, lets a person type in it, and saves it. The text lives
// in the page, because that is where the person is typing; the disk lives here.
// Saving checks the file on disk first: if it changed under the window, the
// person is asked instead of one version quietly replacing the other.
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const core = require("./editor-core");
const files = require("./files");
const brand = require("./brand-data");

const MAX_BYTES = 2_000_000;

let win = null;
let wired = false;
let electron = null;

function host() {
  if (!electron) electron = require("electron");
  return electron;
}

const state = {
  path: "",
  opened: null,
  language: "text",
  bytes: 0,
  eol: "\n",
  note: "",
};

function reset() {
  state.path = "";
  state.opened = null;
  state.language = "text";
  state.bytes = 0;
  state.eol = "\n";
  state.note = "";
}

async function statOf(file) {
  const stat = await fs.stat(file).catch(() => null);
  if (!stat) return null;
  return { size: stat.size, mtimeMs: stat.mtimeMs };
}

async function openFile(target) {
  // path.resolve("") is the working folder, so the "which file" answer has to
  // be decided on what was asked, before it is resolved.
  const asked = String(target ?? "").trim();
  if (!asked) return { ok: false, reason: "Say which file to open." };
  const file = path.resolve(asked);
  const stat = await fs.stat(file).catch(() => null);
  if (!stat) return { ok: false, reason: "There is no file at " + file + "." };
  if (stat.isDirectory())
    return { ok: false, reason: "That is a folder. The editor opens files." };
  if (core.isBinaryName(file))
    return {
      ok: false,
      reason:
        core.nameOf(file) +
        " is not text. Open it in its own app from the file explorer.",
    };
  if (stat.size > MAX_BYTES)
    return {
      ok: false,
      reason:
        "That file is too big for the editor (" +
        (stat.size / 1_048_576).toFixed(1) +
        " MB). Open it in its own app.",
    };
  const raw = await fs.readFile(file);
  const body = core.trimBom(raw.toString("utf8"));
  state.eol = core.detectEol(body);
  const text = core.toEol(body, "\n");
  if (core.looksBinary(text))
    return { ok: false, reason: core.nameOf(file) + " is not text." };
  state.path = file;
  state.opened = { size: stat.size, mtimeMs: stat.mtimeMs };
  state.language = core.languageOf(file);
  state.bytes = stat.size;
  state.note = "";
  return {
    ok: true,
    path: file,
    name: core.nameOf(file),
    text,
    language: state.language,
    bytes: stat.size,
    lines: core.countLines(text),
  };
}

async function saveText(text, { overwrite = false, from = null } = {}) {
  if (!state.path) return { ok: false, reason: "No file is open. Open one first." };
  // The text belongs to the file the window was showing when it was typed. If
  // the window has moved on, saving would write one file's words into another.
  if (from && path.resolve(String(from)) !== path.resolve(state.path))
    return {
      ok: false,
      reason: "The window is showing a different file now, so I did not save. Open it again first.",
    };
  if (typeof text !== "string")
    return { ok: false, reason: "There is no text to save." };
  const now = await statOf(state.path);
  // A file that is gone is the biggest change of all: saving used to bring it
  // back without a word, because a missing file compared as "unchanged".
  if (!now && state.opened && !overwrite)
    return {
      ok: false,
      needsOverwrite: true,
      reason:
        core.nameOf(state.path) +
        " was deleted since it was opened. Save it again, or leave it deleted?",
    };
  if (now && core.changedSince(state.opened, now) && !overwrite)
    return {
      ok: false,
      needsOverwrite: true,
      reason:
        core.nameOf(state.path) +
        " changed on disk since it was opened. Save over it, or reload it?",
    };
  if (files.protectedPath(state.path))
    return { ok: false, reason: "I do not write there." };
  const body = core.toEol(String(text ?? ""), state.eol);
  await fs.writeFile(state.path, body, "utf8");
  const after = await statOf(state.path);
  state.opened = after;
  state.bytes = after ? after.size : Buffer.byteLength(body, "utf8");
  return {
    ok: true,
    path: state.path,
    name: core.nameOf(state.path),
    bytes: state.bytes,
    lines: core.countLines(text),
    text: "Saved " + core.nameOf(state.path) + ".",
  };
}

async function reload() {
  if (!state.path) return { ok: false, reason: "No file is open." };
  return openFile(state.path);
}

async function handle(command = {}) {
  const act = String(command.act || "open");
  try {
    // Opened through the page when the window is up: the page holds the text
    // and the path together, so opening in the module alone leaves the window
    // showing the last file while a later save writes that file's text here.
    if (act === "open") {
      const target = command.path || command.text;
      if (ready()) {
        const answer = await call(
          "window.EDITOR.apply(" + JSON.stringify({ act: "open", path: target }) + ")",
        );
        if (answer && answer.ok !== false) return answer;
        if (answer && answer.reason) return answer;
      }
      return await openFile(target);
    }
    if (act === "save") {
      // Asked without text, this means "save what the window is holding", so
      // the page sends its own text. It never means "write an empty file".
      if (typeof command.text !== "string" && ready())
        return call("window.EDITOR.apply({ act: 'save' })");
      return await saveText(command.text, {
        overwrite: command.overwrite === true,
        from: command.path || null,
      });
    }
    if (act === "reload") {
      if (!state.path) return { ok: false, reason: "No file is open." };
      if (ready())
        return await call("window.EDITOR.apply({ act: 'open', path: " + JSON.stringify(state.path) + " })");
      return await reload();
    }
    // Typing, replacing and finding happen in the page, where the text is.
    if (["insert", "setText", "find", "state", "controls"].includes(act)) {
      if (!ready()) return { ok: false, reason: "The editor is not open." };
      return call("window.EDITOR.apply(" + JSON.stringify(command) + ")");
    }
    if (act === "close") {
      close();
      return { ok: true, text: "Closed the editor." };
    }
    return { ok: false, reason: "That is not something the editor can do: " + act };
  } catch (error) {
    return { ok: false, reason: (error && error.message) || "That did not work." };
  }
}

function wire() {
  if (wired) return;
  wired = true;
  host().ipcMain.handle("editor:do", async (event, command) => handle(command));
}

function open(startFile) {
  wire();
  if (win && !win.isDestroyed()) {
    win.show();
    win.focus();
    if (startFile) apply({ act: "open", path: startFile }).catch(() => {});
    return win;
  }
  const { BrowserWindow, shell } = host();
  win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 640,
    minHeight: 400,
    title: brand.name + " Editor",
    backgroundColor: "#1b1b22",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "editor-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, "editor.html"));
  win.on("closed", () => {
    win = null;
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  // The page is the one holding the text, so the file is opened through it.
  win.webContents.once("did-finish-load", () => {
    if (startFile) apply({ act: "open", path: startFile }).catch(() => {});
  });
  return win;
}

function close() {
  if (win && !win.isDestroyed()) win.close();
  win = null;
}

function ready() {
  return Boolean(win && !win.isDestroyed());
}

async function call(script) {
  if (!ready()) throw Error("The editor is not open.");
  return win.webContents.executeJavaScript(script, true);
}

async function apply(command) {
  return call("window.EDITOR.apply(" + JSON.stringify(command || {}) + ")");
}

async function controls() {
  return call("window.EDITOR.controls()");
}

async function stateOf() {
  return call("window.EDITOR.state()");
}

async function capture() {
  if (!ready()) throw Error("The editor is not open.");
  const image = await win.webContents.capturePage();
  return image.toPNG();
}

module.exports = {
  open,
  close,
  ready,
  apply,
  controls,
  state: stateOf,
  capture,
  handle,
  reset,
  _state: state,
  openFile,
  saveText,
};
