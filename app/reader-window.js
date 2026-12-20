// Shadow Reader, opened as a window and driven by name.
//
// The PDF is read once, here, and the page is handed a book it can draw: each
// page's words in paragraphs, and the picture when a page is a scan. Shadow
// turns pages, searches and asks for cards through the same controls a hand
// uses (window.READER.apply), so nothing is clicked at a guess.
const { BrowserWindow } = require("electron");
const path = require("node:path");
const core = require("./reader-core");

let windowRef = null;
let book = null;
let onCards = null;

function ready() {
  return Boolean(windowRef && !windowRef.isDestroyed());
}

function view() {
  if (!book) return null;
  return {
    name: path.basename(book.file || ""),
    title: book.title || "",
    pageCount: book.pageCount,
    scanned: book.scanned,
    damaged: Boolean(book.damaged),
    reason: book.reason,
    pages: book.pages.map((page) => ({
      number: page.number,
      text: page.text.slice(0, 4000),
      words: page.words,
      blocks: core.paragraphs(page.text),
      picture: page.picture,
    })),
  };
}

async function call(script) {
  if (!ready()) throw Error("The reader is not open.");
  return windowRef.webContents.executeJavaScript(script, true);
}

function open(options = {}) {
  if (typeof options.onCards === "function") onCards = options.onCards;
  if (options.file) load(options.file);
  if (ready()) {
    windowRef.show();
    windowRef.focus();
    if (book) call("window.READER.apply(" + JSON.stringify({ act: "load", book: view() }) + ")").catch(() => {});
    return windowRef;
  }
  windowRef = new BrowserWindow({
    width: 1180,
    height: 860,
    minWidth: 820,
    minHeight: 560,
    title: "Shadow Reader",
    backgroundColor: "#e8e5dd",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "study-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  windowRef.loadFile(path.join(__dirname, "reader.html"));
  windowRef.on("closed", () => {
    windowRef = null;
  });
  windowRef.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  windowRef.webContents.on("will-navigate", (event) => event.preventDefault());
  return windowRef;
}

// A PDF is read here, before the page sees it. A file that cannot be read is
// refused with one sentence and nothing is opened on a guess.
function load(file) {
  const wanted = String(file || "").trim();
  if (!wanted) throw Error("Which PDF should I open?");
  const full = path.resolve(wanted);
  let next;
  try {
    next = core.read(full);
  } catch (error) {
    if (/ENOENT/.test(error.message)) throw Error("There is no file at " + full + ".");
    throw error;
  }
  book = next;
  return {
    file: full,
    pages: book.pageCount,
    scanned: book.scanned,
    damaged: Boolean(book.damaged),
    reason: book.reason,
    title: book.title,
  };
}

async function show() {
  open();
  // The page needs a moment to lay out before the book lands on it.
  for (let i = 0; i < 40; i++) {
    try {
      return await call("window.READER.apply(" + JSON.stringify({ act: "load", book: view() }) + ")");
    } catch {
      await new Promise((done) => setTimeout(done, 100));
    }
  }
  throw Error("The reader window did not come up.");
}

async function apply(command) {
  return call("window.READER.apply(" + JSON.stringify(command || {}) + ")");
}

async function controls() {
  return call("window.READER.controls()");
}

async function state() {
  return call("window.READER.state()");
}

function find(query) {
  return book ? core.search(book.pages, query) : [];
}

function page(number) {
  if (!book) return null;
  return core.pageAt(book.pages, number);
}

async function capture() {
  if (!ready()) throw Error("The reader is not open.");
  const image = await windowRef.webContents.capturePage();
  return image.toPNG();
}

function close() {
  if (ready()) windowRef.close();
  windowRef = null;
  book = null;
}

module.exports = {
  open,
  show,
  view,
  load,
  apply,
  controls,
  state,
  find,
  page,
  capture,
  close,
  ready,
  book: () => book,
  cards: () => onCards,
};
