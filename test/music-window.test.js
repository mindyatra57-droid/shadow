const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// A stand-in for Electron, in the module cache before the music window is
// loaded. The page takes a moment to exist, as a real one does: the first
// scripts it is sent fail the way an executeJavaScript does before the page's
// own script has run.
const calls = [];
let delayLoads = 0;
class FakeWindow {
  constructor() {
    this.destroyed = false;
    this.webContents = {
      executeJavaScript: async (script) => {
        calls.push(script);
        if (delayLoads > 0) {
          delayLoads -= 1;
          throw new TypeError("Cannot read properties of undefined (reading 'apply')");
        }
        if (script.includes("typeof window.MUSIC")) return true;
        return { ok: true };
      },
      setWindowOpenHandler() {},
      on() {},
      capturePage: async () => ({ toPNG: () => Buffer.alloc(0) }),
    };
  }
  loadFile() {}
  on() {}
  show() {}
  focus() {}
  isDestroyed() {
    return this.destroyed;
  }
  close() {
    this.destroyed = true;
  }
}
const electron = {
  app: { getPath: () => os.tmpdir() },
  BrowserWindow: FakeWindow,
  dialog: { showOpenDialog: async () => ({ canceled: true }) },
  ipcMain: { handle() {} },
};
const key = require.resolve("electron");
require.cache[key] = { id: key, filename: key, loaded: true, exports: electron, children: [], paths: [] };

const music = require("../app/music-window");

test("a playlist can be made on a window that has only just opened", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "music-window-"));
  fs.writeFileSync(path.join(dir, "01 - One.mp3"), "");
  fs.writeFileSync(path.join(dir, "02 - Two.mp3"), "");
  calls.length = 0;
  delayLoads = 6;
  const made = await music.setPlaylist("Chalees", dir);
  assert.equal(made.ok, true);
  // It waited for the page rather than sending a command into nothing.
  assert.ok(calls.some((script) => script.includes("typeof window.MUSIC")));
  assert.ok(calls.some((script) => script.includes("setPlaylist")));
});
