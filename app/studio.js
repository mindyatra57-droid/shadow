// Shadow's own drawing app, opened as a window and driven by name.
//
// The window is a real app: a person can draw in it. Shadow drives it through
// the same controls it shows (window.STUDIO.apply), so there is no clicking at
// a guess and no coordinate that drifts when the window moves. A stroke Shadow
// draws is a stroke on the canvas, and a save is a PNG on the Desktop.
const { app, BrowserWindow, dialog, ipcMain, screen, shell } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const core = require("./paint-core");

let windowRef = null;
let wired = false;
// The page's own load. A step that opens the app and draws in it arrives in
// the same breath, and the first drawing used to run against a window whose
// page had not loaded yet, so it failed on a page with nothing in it.
let loading = null;
let loadError = null;

// Downloads is where he asked for his drawings, and the fallback is Pictures.
function downloads() {
  try {
    return app.getPath("downloads");
  } catch {
    return app.getPath("pictures");
  }
}

const MAGIC = {
  png: "89504e470d0a1a0a",
  jpeg: "ffd8ff",
};

// A drawing, as a file. PNG or JPEG, to the path he or Shadow names, and to
// Downloads with a dated name when nobody chose.
async function writeImage(dataUrl, { target = null, format = null, quality } = {}) {
  const text = String(dataUrl || "");
  const match = /^data:(image\/(png|jpeg));base64,([A-Za-z0-9+/=\s]+)$/.exec(text);
  if (!match) throw Error("The canvas did not send a picture.");
  const kind = match[2] === "jpeg" ? "jpeg" : "png";
  const bytes = Buffer.from(match[3], "base64");
  if (!bytes.subarray(0, 8).toString("hex").startsWith(MAGIC[kind]))
    throw Error("That is not a " + kind.toUpperCase() + ".");
  const wanted = format ? core.extensionFor(format) : kind;
  let file = target ? path.resolve(String(target)) : path.join(downloads(), core.fileName(new Date(), wanted));
  // A path with no extension gets the one for the format; a path with the wrong
  // one keeps its name and the bytes are what the format says.
  if (!path.extname(file)) file += "." + wanted;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, bytes, { mode: 0o644 });
  return { ok: true, path: file, bytes: bytes.length, format: wanted, quality: kind === "jpeg" ? Number(quality) || 0.92 : null };
}

// Kept for the older caller: a PNG in Downloads.
async function writePNG(dataUrl) {
  return writeImage(dataUrl, { format: "png" });
}

function wire() {
  if (wired) return;
  wired = true;
  // The page's own Save button comes through here.
  // The window's own Save button: he picks the folder and the name.
  ipcMain.handle("studio:save", async (event, payload) => {
    try {
      const dataUrl = typeof payload === "string" ? payload : payload?.dataUrl;
      const format = typeof payload === "object" && payload?.format ? core.extensionFor(payload.format) : "png";
      const picked = await dialog.showSaveDialog(windowRef, {
        title: "Save the drawing",
        defaultPath: path.join(downloads(), core.fileName(new Date(), format)),
        filters:
          format === "jpeg"
            ? [{ name: "JPEG picture", extensions: ["jpg", "jpeg"] }]
            : [{ name: "PNG picture", extensions: ["png"] }],
      });
      if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
      const answer = await writeImage(dataUrl, { target: picked.filePath, format });
      if (windowRef && !windowRef.isDestroyed())
        windowRef.webContents.send("studio:saved", answer.path);
      return answer;
    } catch (error) {
      return { ok: false, reason: error.message };
    }
  });
}

// The window fits the screen it opens on. A screen reports its work area only
// once the app is ready, so a caller with no display yet gets the old size.
function sheetSize() {
  const area = screen?.getPrimaryDisplay?.()?.workArea;
  return {
    width: Math.min(1480, Math.max(900, (area?.width || 1520) - 40)),
    height: Math.min(980, Math.max(640, (area?.height || 1020) - 40)),
  };
}

function open() {
  wire();
  if (windowRef && !windowRef.isDestroyed()) {
    windowRef.show();
    windowRef.focus();
    return windowRef;
  }
  windowRef = new BrowserWindow({
    // As large as the screen allows, never larger: a window bigger than the
    // display put the bottom of the sheet out of reach on a laptop.
    ...sheetSize(),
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
  loadError = null;
  loading = windowRef.loadFile(path.join(__dirname, "paint.html")).then(
    () => {},
    (error) => {
      loadError = error;
    },
  );
  windowRef.on("closed", () => {
    windowRef = null;
    loading = null;
    loadError = null;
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
  await loading;
  if (loadError)
    throw Error("The drawing app did not open: " + loadError.message);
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

async function snapshot(format = "png", quality = 0.92) {
  const kind = core.extensionFor(format);
  const type = kind === "jpeg" ? "image/jpeg" : "image/png";
  const q = Math.max(0.3, Math.min(1, Number(quality) || 0.92));
  return call(
    "document.getElementById('canvas').toDataURL(" +
      JSON.stringify(type) +
      (kind === "jpeg" ? ", " + q : "") +
      ")",
  );
}

// The window as it looks, for checking a drawing actually landed on the page.
async function capture() {
  if (!ready()) throw Error("The drawing app is not open.");
  // The page has to be up first: a picture taken before it loads is blank, and
  // a blank picture reads as "the drawing did not render".
  await loading;
  if (loadError)
    throw Error("The drawing app did not open: " + loadError.message);
  if (!ready()) throw Error("The drawing app is not open.");
  const image = await windowRef.webContents.capturePage();
  return image.toPNG();
}

// Shadow's save: where he said, or Downloads with a dated name.
async function save({ path: target = null, format = "png", quality = 0.92 } = {}) {
  open();
  const dataUrl = await snapshot(format, quality);
  return writeImage(dataUrl, { target, format, quality });
}

function close() {
  if (windowRef && !windowRef.isDestroyed()) windowRef.close();
  windowRef = null;
}

module.exports = { open, close, apply, controls, state, snapshot, capture, save, ready, writePNG, writeImage, call };
