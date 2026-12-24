const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");

// A stand-in for Electron, put in the module cache before the drawing app is
// loaded, so the app can be opened without a real window.
class FakeWindow {
  constructor() {
    this.webContents = {
      loaded: false,
      executeJavaScript: (script) => {
        if (!this.webContents.loaded)
          return Promise.reject(
            new TypeError("Cannot read properties of undefined (reading 'apply')"),
          );
        return Promise.resolve("ran: " + script);
      },
      on() {},
      send() {},
      setWindowOpenHandler() {},
      capturePage: async () => {
        if (!this.webContents.loaded)
          throw new Error("Cannot capture a page that has not loaded");
        return { toPNG: () => Buffer.alloc(0) };
      },
    };
  }
  loadFile() {
    // The page finishes loading a moment after the window opens.
    return new Promise((done) =>
      setTimeout(() => {
        this.webContents.loaded = true;
        done();
      }, 20),
    );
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
  dialog: { showSaveDialog: async () => ({ canceled: true }) },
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

const studio = require("../app/studio");

test("a call made the moment the drawing app opens waits for its page", async () => {
  studio.open();
  const answer = await studio.apply({ act: "mode", mode: "paint" });
  assert.match(String(answer), /^ran: /);
  studio.close();
});

test("a picture taken the moment the drawing app opens waits for its page", async () => {
  studio.open();
  const png = await studio.capture();
  assert(Buffer.isBuffer(png));
  studio.close();
});

test("a call after the app is closed says so instead of failing on a page", async () => {
  await assert.rejects(() => studio.apply({ act: "mode", mode: "paint" }), /not open/);
});
