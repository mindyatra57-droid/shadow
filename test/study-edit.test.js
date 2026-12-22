const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");

// A stand-in for Electron, in the module cache before the study screens load,
// so their windows can be opened without a real one.
class FakeWindow {
  constructor() {
    this.webContents = {
      executeJavaScript: async () => ({ ok: true }),
      on() {},
      send() {},
      setWindowOpenHandler() {},
      capturePage: async () => ({ toPNG: () => Buffer.alloc(0) }),
    };
  }
  loadFile() {
    return Promise.resolve();
  }
  isDestroyed() {
    return Boolean(this.destroyed);
  }
  show() {}
  focus() {}
  close() {
    this.destroyed = true;
  }
  on() {}
}
const electron = {
  app: { getPath: () => os.tmpdir() },
  BrowserWindow: FakeWindow,
  dialog: { showOpenDialog: async () => ({ canceled: true }) },
  ipcMain: { handle() {} },
  shell: { openExternal() {} },
};
const key = require.resolve("electron");
require.cache[key] = {
  id: key,
  filename: key,
  loaded: true,
  exports: electron,
  children: [],
  paths: [],
};

const study = require("../app/study-apps");

// The notes store the app hands the screens: a list, an add, an amend, a remove.
function store(notes = []) {
  const all = notes.map((note) => ({ ...note }));
  return {
    all,
    list: (kind, { limit = 500 } = {}) => all.slice(0, limit),
    add: (kind, record) => {
      const saved = { ...record, at: Date.now() };
      all.unshift(saved);
      return saved;
    },
    amend: (kind, at, patch) => {
      const found = all.find((note) => note.at === at);
      if (!found) return null;
      Object.assign(found, patch);
      return found;
    },
    remove: (kind, at) => {
      const at2 = all.findIndex((note) => note.at === at);
      if (at2 < 0) return false;
      all.splice(at2, 1);
      return true;
    },
  };
}

test("editing a note keeps its own title instead of the words used to find it", async () => {
  const memory = store([{ at: 1000, title: "Shopping list", text: "milk", tags: [] }]);
  await study.run({ action: "notepad", op: "open" }, { memory });
  const answer = await study.run(
    { action: "notepad", op: "edit", name: "shopping", text: "milk and eggs" },
    { memory },
  );
  assert.match(answer.result, /Shopping list/);
  assert.equal(memory.all[0].title, "Shopping list");
  assert.equal(memory.all[0].text, "milk and eggs");
});
