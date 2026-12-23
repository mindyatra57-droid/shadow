// Shadow Music, opened as a window and driven by name. The library lives on
// disk in the app's own folder: which folders he added, and the playlists he
// made. Nothing is copied out of his music folders.
const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const core = require("./music-core");

let windowRef = null;
let wired = false;
const MAX_FILES = 5000;

function storeFile() {
  return path.join(app.getPath("userData"), "music.json");
}

async function readStore() {
  try {
    const data = JSON.parse(await fs.readFile(storeFile(), "utf8"));
    return {
      folders: Array.isArray(data.folders) ? data.folders.filter((item) => typeof item === "string") : [],
      playlists: Array.isArray(data.playlists) ? data.playlists : [],
      shuffle: Boolean(data.shuffle),
      repeat: data.repeat === "one" || data.repeat === "off" ? data.repeat : "all",
      volume: typeof data.volume === "number" ? data.volume : 0.8,
      view: data.view && typeof data.view === "object" ? data.view : { kind: "all", name: "" },
    };
  } catch {
    return { folders: [], playlists: [], shuffle: false, repeat: "all", volume: 0.8, view: { kind: "all", name: "" } };
  }
}

async function writeStore(data) {
  const file = storeFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = file + ".new";
  await fs.writeFile(temp, JSON.stringify(data, null, 1), { mode: 0o600 });
  await fs.rename(temp, file);
}

// Every audio file under a folder, deepest included, without following links
// out of it and without walking the same folder twice.
// The page is still loading for a moment after the window is created, so the
// first call waits for it, the way the notes, cards and reader windows do.
async function loaded() {
  for (let i = 0; i < 40; i++) {
    try {
      if (await call("typeof window.MUSIC === \"object\"")) return true;
    } catch {}
    await new Promise((done) => setTimeout(done, 100));
  }
  throw Error("The music player did not come up.");
}

// A folder he handed over, saved as a playlist by name.
async function setPlaylist(name, folder) {
  open();
  const files = await scan(folder);
  if (!files.length) return { ok: false, reason: "I found no songs in " + folder + "." };
  await loaded();
  return apply({ act: "setPlaylist", name, files });
}

async function scan(folder, limit = MAX_FILES) {
  const found = [];
  const queue = [folder];
  const seen = new Set();
  while (queue.length && found.length < limit) {
    const dir = queue.shift();
    let entries = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (entry.name === "node_modules") continue;
        queue.push(full);
        continue;
      }
      if (!core.isAudio(entry.name)) continue;
      const key = full.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(full);
      if (found.length >= limit) break;
    }
  }
  return found;
}

async function libraryFiles(store) {
  const all = [];
  for (const folder of store.folders) {
    for (const file of await scan(folder)) all.push(file);
  }
  return all;
}

function wire() {
  if (wired) return;
  wired = true;
  ipcMain.handle("music:load", async () => {
    const store = await readStore();
    return { ...store, files: await libraryFiles(store) };
  });
  ipcMain.handle("music:save", async (event, data) => {
    const store = await readStore();
    const next = {
      folders: store.folders,
      playlists: Array.isArray(data?.playlists) ? data.playlists : store.playlists,
      shuffle: Boolean(data?.shuffle),
      repeat: data?.repeat === "one" || data?.repeat === "off" ? data.repeat : "all",
      volume: typeof data?.volume === "number" ? data.volume : store.volume,
      view: data?.view && typeof data.view === "object" ? data.view : store.view,
    };
    await writeStore(next);
    return { ok: true };
  });
  ipcMain.handle("music:pick", async () => {
    const picked = await dialog.showOpenDialog(windowRef, {
      title: "Add a music folder",
      properties: ["openDirectory"],
    });
    if (picked.canceled || !picked.filePaths[0]) return { ok: false, canceled: true };
    const folder = picked.filePaths[0];
    const store = await readStore();
    if (!store.folders.includes(folder)) store.folders.push(folder);
    await writeStore(store);
    return { ok: true, folder, files: await libraryFiles(store) };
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
    width: 1180,
    height: 760,
    minWidth: 820,
    minHeight: 520,
    title: "Shadow Music",
    backgroundColor: "#12121a",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "music-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  windowRef.loadFile(path.join(__dirname, "music.html"));
  windowRef.on("closed", () => {
    windowRef = null;
  });
  windowRef.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  windowRef.webContents.on("will-navigate", (event) => event.preventDefault());
  return windowRef;
}

function ready() {
  return Boolean(windowRef && !windowRef.isDestroyed());
}

async function call(script) {
  if (!ready()) throw Error("The music player is not open.");
  return windowRef.webContents.executeJavaScript(script, true);
}

async function apply(command) {
  return call("window.MUSIC.apply(" + JSON.stringify(command || {}) + ")");
}

async function controls() {
  return call("window.MUSIC.controls()");
}

async function state() {
  return call("window.MUSIC.state()");
}

async function capture() {
  if (!ready()) throw Error("The music player is not open.");
  const image = await windowRef.webContents.capturePage();
  return image.toPNG();
}

function close() {
  if (windowRef && !windowRef.isDestroyed()) windowRef.close();
  windowRef = null;
}

module.exports = { open, close, apply, controls, state, capture, scan, setPlaylist, readStore, writeStore, ready, loaded };
