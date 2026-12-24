// Shadow Files, opened as a window and driven by name.
//
// Every file action Shadow needs for ordinary work lives here: browse, open,
// copy, move, rename, delete, make a folder. They are the same actions the
// window's own buttons take, so there is one implementation and not two, and
// nothing falls back to a shell command for work a file manager can do.
//
// Two rules hold throughout:
// - Nothing is overwritten. A name that is taken gets a number.
// - Deleting asks first, in the window, and the person's click is the only
//   thing that approves it. A model cannot approve its own deletion.
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const core = require("./explorer-core");
const files = require("./files");
const brand = require("./brand-data");

const MAX_ENTRIES = 2000;

let win = null;
let wired = false;
let electron = null;

function host() {
  if (!electron) electron = require("electron");
  return electron;
}

function home() {
  try {
    return host().app.getPath("home");
  } catch {
    return os.homedir();
  }
}

const state = {
  dir: "",
  rows: [],
  selected: "",
  clipboard: null,
  sort: { by: "name", dir: 1 },
  query: "",
  pending: null,
  note: "",
};

function reset() {
  state.dir = "";
  state.rows = [];
  state.selected = "";
  state.clipboard = null;
  state.sort = { by: "name", dir: 1 };
  state.query = "";
  state.pending = null;
  state.note = "";
}

function view() {
  return {
    dir: state.dir,
    rows: state.rows,
    showing: core.matchQuery(state.rows, state.query),
    selected: state.selected,
    clipboard: state.clipboard
      ? { mode: state.clipboard.mode, names: state.clipboard.paths.map((item) => path.basename(item)) }
      : null,
    sort: state.sort,
    query: state.query,
    pending: state.pending,
    note: state.note,
    crumbs: core.crumbs(state.dir),
    summary: core.summary(state.rows),
    up: core.parentOf(state.dir),
  };
}

async function listing(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const rows = [];
  // Hidden files stay out of the way, the way they do in Explorer, and they do
  // not use up the room the visible ones need.
  const visible = entries.filter((entry) => !entry.name.startsWith("."));
  for (const entry of visible.slice(0, MAX_ENTRIES)) {
    const full = path.join(dir, entry.name);
    let stat = null;
    try {
      stat = await fs.lstat(full);
    } catch {
      continue;
    }
    const folder = stat.isDirectory();
    rows.push({
      name: entry.name,
      path: full,
      folder,
      link: stat.isSymbolicLink(),
      size: folder ? 0 : stat.size,
      at: stat.mtimeMs,
      kind: core.kindOf(entry.name, folder),
    });
  }
  return core.sortEntries(rows, state.sort);
}

async function go(dir) {
  const target = path.resolve(String(dir || home()));
  const stat = await fs.stat(target).catch(() => null);
  if (!stat) return { ok: false, reason: "There is no folder at " + target + "." };
  if (!stat.isDirectory()) return { ok: false, reason: target + " is a file, not a folder." };
  try {
    state.rows = await listing(target);
  } catch (error) {
    return {
      ok: false,
      reason:
        error && error.code === "EACCES"
          ? "Windows does not let me read " + target + "."
          : "I could not read " + target + ".",
    };
  }
  state.dir = target;
  state.selected = "";
  state.query = "";
  state.pending = null;
  return { ok: true, dir: target, count: state.rows.length };
}

async function refresh() {
  if (!state.dir) return go(home());
  return go(state.dir);
}

function entryAt(target) {
  return state.rows.find((row) => row.path === target) || null;
}

// A name means a name in the folder on screen: "notes.md" is this folder's
// notes.md, not one beside the program's working directory.
function at(target) {
  const text = String(target || "").trim();
  if (!text) return state.dir || home();
  if (path.isAbsolute(text)) return files.expand(text);
  return path.resolve(state.dir || home(), text);
}

// A folder cannot be copied or moved inside itself: that is an endless copy.
function within(parent, child) {
  const a = path.resolve(parent).toLowerCase();
  const b = path.resolve(child).toLowerCase();
  return b === a || b.startsWith(a.endsWith(path.sep) ? a : a + path.sep);
}

async function unique(destDir, name) {
  const taken = await fs.readdir(destDir).catch(() => []);
  return path.join(destDir, core.freeName(name, taken));
}

async function place(target) {
  const source = at(target);
  const entry = entryAt(source);
  if (!entry) throw Error("That is not one of the items in this folder.");
  if (files.protectedPath(source)) throw Error("I do not change anything there.");
  return entry;
}

// Shadow drives the window through handle(); the window draws what the page
// says. So after a change made from outside the page, the page is asked to draw
// the new listing. Otherwise the window keeps showing the folder it had while
// Shadow reports the folder it moved to, and a click there acts on the old one.
async function handle(command = {}, { paint = true } = {}) {
  const answer = await run(command);
  const act = String(command.act || "open");
  if (paint && ready() && !["list", "refresh", "close", "state"].includes(act))
    apply({ act: "list" }).catch(() => {});
  return answer;
}

async function run(command = {}) {
  const act = String(command.act || "open");
  // A name may arrive as a path or, for the actions that take one thing, as
  // the text itself. Rename and newFolder keep their text: that is the new name.
  const wanted = command.path
    ? String(command.path)
    : ["select", "copy", "cut", "delete", "openFile"].includes(act)
      ? String(command.text || "")
      : "";
  try {
    if (act === "open") {
      if (wanted) {
        const where = at(wanted);
        const stat = await fs.stat(where).catch(() => null);
        if (stat && !stat.isDirectory()) return await openFile(where);
      }
      const answer = await go(wanted ? at(wanted) : state.dir || home());
      if (!answer.ok) return answer;
      return { ok: true, ...answer, listing: view() };
    }
    if (act === "list" || act === "refresh") {
      const answer = await refresh();
      if (!answer.ok) return answer;
      return { ok: true, ...answer, listing: view() };
    }
    if (act === "up") {
      const parent = core.parentOf(state.dir);
      if (!parent) return { ok: false, reason: "This is the top of the drive." };
      const answer = await go(parent);
      if (!answer.ok) return answer;
      return { ok: true, ...answer, listing: view() };
    }
    if (act === "home") {
      const answer = await go(home());
      if (!answer.ok) return answer;
      return { ok: true, ...answer, listing: view() };
    }
    if (act === "openFile") {
      const target = wanted || state.selected;
      if (!target) return { ok: false, reason: "Select a file first." };
      return await openFile(at(target));
    }
    if (act === "select") {
      if (!wanted && !state.selected)
        return { ok: false, reason: "Select an item first." };
      const entry = entryAt(at(wanted || state.selected));
      if (!entry) return { ok: false, reason: "That is not one of the items in this folder." };
      state.selected = entry.path;
      return { ok: true, selected: entry.path, listing: view() };
    }
    if (act === "copy" || act === "cut") {
      const entry = await place(wanted || state.selected);
      state.clipboard = { mode: act, paths: [entry.path] };
      return {
        ok: true,
        copied: entry.name,
        mode: act,
        listing: view(),
      };
    }
    if (act === "paste") {
      if (!state.clipboard) return { ok: false, reason: "There is nothing copied." };
      const destDir = at(wanted || state.dir);
      const stat = await fs.stat(destDir).catch(() => null);
      if (!stat || !stat.isDirectory())
        return { ok: false, reason: "Paste into a folder, not into a file." };
      const done = [];
      for (const source of state.clipboard.paths) {
        // Copied or moved, a folder inside itself is an endless copy: the copy
        // keeps landing in the thing it is copying.
        if (within(source, destDir))
          return { ok: false, reason: "A folder cannot go inside itself." };
        const target = await unique(destDir, path.basename(source));
        if (state.clipboard.mode === "cut") await files.move(source, target);
        else await files.copy(source, target);
        done.push(path.basename(target));
      }
      const mode = state.clipboard.mode;
      state.clipboard = mode === "cut" ? null : state.clipboard;
      const answer = await go(state.dir);
      if (!answer.ok) return answer;
      return {
        ok: true,
        mode,
        done,
        text:
          (mode === "cut" ? "Moved " : "Copied ") +
          done.join(", ") +
          " into " +
          path.basename(destDir),
        listing: view(),
      };
    }
    if (act === "rename") {
      const entry = await place(wanted || state.selected);
      const check = core.validName(command.text);
      if (!check.ok) return { ok: false, reason: check.reason };
      const target = path.join(path.dirname(entry.path), check.name);
      if (target === entry.path) return { ok: true, renamed: false, text: "It already has that name." };
      if (await fs.stat(target).catch(() => null))
        return { ok: false, reason: "There is already something called " + check.name + "." };
      await files.rename(entry.path, check.name);
      const answer = await go(state.dir);
      if (!answer.ok) return answer;
      return { ok: true, renamed: true, path: target, text: "Renamed to " + check.name + ".", listing: view() };
    }
    if (act === "newFolder") {
      const name = String(command.text || "New folder");
      const taken = await fs.readdir(state.dir).catch(() => []);
      const free = core.freeName(name, taken);
      await files.makeFolder(path.join(state.dir, free));
      const answer = await go(state.dir);
      if (!answer.ok) return answer;
      return { ok: true, path: path.join(state.dir, free), text: "Made " + free + ".", listing: view() };
    }
    if (act === "delete") {
      const entry = await place(wanted || state.selected);
      const permanent = command.permanent === true;
      const question = core.questionFor({
        name: entry.name,
        folder: entry.folder,
        permanent,
      });
      state.pending = { kind: "delete", path: entry.path, permanent, question };
      return {
        ok: true,
        waiting: true,
        question,
        listing: view(),
      };
    }
    if (act === "approve") {
      // Only the window's own confirm button reaches this. Shadow cannot.
      const pending = state.pending;
      if (!pending) return { ok: false, reason: "There is nothing waiting for a yes." };
      state.pending = null;
      const target = pending.path;
      const entry = entryAt(target);
      if (pending.kind === "open") {
        const shell = host().shell;
        if (!shell || typeof shell.openPath !== "function")
          return { ok: false, reason: "Opening a file needs the window." };
        const opened = await shell.openPath(target);
        if (opened)
          return { ok: false, reason: "I could not open " + path.basename(target) + ": " + opened };
        return { ok: true, text: "Opened " + path.basename(target) + ".", listing: view() };
      }
      if (pending.permanent) {
        const gone = await files.remove(target);
        const answer = await go(state.dir);
        if (!answer.ok) return answer;
        return {
          ok: true,
          deleted: target,
          permanent: true,
          text: "Deleted " + path.basename(gone.path) + " for good.",
          listing: view(),
        };
      }
      await host().shell.trashItem(target);
      const answer = await go(state.dir);
      if (!answer.ok) return answer;
      return {
        ok: true,
        deleted: target,
        text:
          "Moved " +
          (entry ? entry.name : path.basename(target)) +
          " to the Recycle Bin.",
        listing: view(),
      };
    }
    if (act === "cancel") {
      const had = Boolean(state.pending);
      state.pending = null;
      return { ok: true, cancelled: had, listing: view() };
    }
    if (act === "search") {
      state.query = String(command.text || "");
      return { ok: true, showing: core.matchQuery(state.rows, state.query).length, listing: view() };
    }
    if (act === "sort") {
      const by = core.SORTS.includes(command.text) ? command.text : state.sort.by;
      state.sort = { by, dir: state.sort.by === by ? -state.sort.dir : 1 };
      state.rows = core.sortEntries(state.rows, state.sort);
      return { ok: true, sort: state.sort, listing: view() };
    }
    if (act === "close") {
      close();
      return { ok: true, text: "Closed the file explorer." };
    }
    return { ok: false, reason: "That is not something the file explorer can do: " + act };
  } catch (error) {
    return { ok: false, reason: (error && error.message) || "That did not work." };
  }
}

async function openFile(target) {
  const stat = await fs.stat(target).catch(() => null);
  if (!stat) return { ok: false, reason: "There is no file at " + target + "." };
  if (stat.isDirectory()) {
    const answer = await go(target);
    if (!answer.ok) return answer;
    return { ok: true, ...answer, listing: view() };
  }
  if (core.runsOnOpen(target)) {
    // A program is not a document: it runs, and that is the person's call.
    const question = core.runQuestion(path.basename(target));
    state.pending = { kind: "open", path: target, question };
    return { ok: true, waiting: true, question, listing: view() };
  }
  const shell = host().shell;
  if (!shell || typeof shell.openPath !== "function")
    return { ok: false, reason: "Opening a file needs the window." };
  const opened = await shell.openPath(target);
  if (opened) return { ok: false, reason: "I could not open " + path.basename(target) + ": " + opened };
  return { ok: true, text: "Opened " + path.basename(target) + " in its own app." };
}

// The places a person starts from, with the folders this computer actually has.
function places() {
  const list = [];
  const names = [
    ["Home", "home"],
    ["Desktop", "desktop"],
    ["Documents", "documents"],
    ["Downloads", "downloads"],
    ["Pictures", "pictures"],
  ];
  for (const [label, key] of names) {
    try {
      const where = host().app.getPath(key);
      if (where) list.push({ label, path: where });
    } catch {}
  }
  if (process.platform === "win32")
    for (const letter of "CDEFGH") list.push({ label: letter + ":", path: letter + ":\\" });
  return list;
}

function wire() {
  if (wired) return;
  wired = true;
  host().ipcMain.handle("explorer:do", async (event, command) =>
    handle(command, { paint: false }),
  );
  host().ipcMain.handle("explorer:places", () => places());
}

function open(startDir) {
  wire();
  if (win && !win.isDestroyed()) {
    win.show();
    win.focus();
    // Through the page, so what it shows and what the app holds cannot drift.
    if (startDir) apply({ act: "open", path: startDir }).catch(() => {});
    return win;
  }
  const { BrowserWindow, shell } = host();
  win = new BrowserWindow({
    width: 1080,
    height: 720,
    minWidth: 720,
    minHeight: 460,
    title: brand.name + " Files",
    backgroundColor: "#f4f3ef",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "explorer-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // The page asks for a listing as soon as it loads, so the folder is set
  // before the page exists and not after.
  if (!state.dir) state.dir = path.resolve(startDir || home());
  win.loadFile(path.join(__dirname, "explorer.html"));
  win.on("closed", () => {
    win = null;
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  // The page asks for its first listing as it loads; this is for the folder a
  // caller asked for, which arrives before the page exists.
  win.webContents.once("did-finish-load", () => {
    apply({ act: "list" }).catch(() => {});
  });
  go(state.dir).catch(() => {});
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
  if (!ready()) throw Error("The file explorer is not open.");
  return win.webContents.executeJavaScript(script, true);
}

async function apply(command) {
  return call("window.FILES.apply(" + JSON.stringify(command || {}) + ")");
}

async function controls() {
  return call("window.FILES.controls()");
}

async function stateOf() {
  return call("window.FILES.state()");
}

async function capture() {
  if (!ready()) throw Error("The file explorer is not open.");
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
  places,
  reset,
  _state: state,
  home,
};
