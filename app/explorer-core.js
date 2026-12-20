// The file explorer's head, with no window and no disk in it: what a file is,
// what a name may be, how a folder is ordered, and what a copy is called when
// the name is already taken. The page draws what this decides, the window asks
// it before it touches a file, and a test can read the same answers without a
// screen.

const FOLDER = "folder";

const KINDS = {
  image: [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico", ".svg", ".heic", ".tif", ".tiff", ".avif"],
  audio: [".mp3", ".wav", ".m4a", ".aac", ".ogg", ".oga", ".flac", ".opus", ".wma", ".aiff"],
  video: [".mp4", ".mkv", ".mov", ".avi", ".webm", ".wmv", ".flv", ".m4v"],
  document: [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".rtf", ".txt", ".md"],
  code: [".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".json", ".html", ".htm", ".css", ".py", ".sh", ".ps1", ".bat", ".cmd", ".c", ".h", ".cpp", ".java", ".rs", ".go", ".rb", ".php", ".sql", ".yml", ".yaml", ".toml", ".ini", ".env"],
  archive: [".zip", ".7z", ".rar", ".gz", ".tar", ".bz2", ".xz", ".iso"],
  program: [".exe", ".msi", ".dll", ".app", ".deb", ".rpm", ".apk", ".appimage", ".bat"],
};

// Names Windows keeps for devices. A file cannot carry one, with or without an
// extension: "con.txt" is the console, not a text file.
const DEVICES = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

const ILLEGAL = /[\\/:*?"<>|\p{Cc}]/u;

// Opening one of these runs it. A file manager opens them for a person who
// asked with a double-click; Shadow has to ask first, because "open
// setup.exe" and "open notes.txt" are not the same request.
const RUNS = [
  ".exe", ".com", ".bat", ".cmd", ".msi", ".scr", ".ps1", ".vbs", ".jar",
  ".appimage", ".sh", ".lnk", ".url", ".pif", ".cpl", ".msc", ".reg",
];

function runsOnOpen(name) {
  return RUNS.includes(extensionOf(name));
}

function runQuestion(name) {
  return (
    'Run "' +
    String(name || "this file") +
    '"? A program can change this PC, and it is not the same as opening a document.'
  );
}

function extensionOf(name) {
  const text = String(name || "");
  const dot = text.lastIndexOf(".");
  // A name that starts with a dot and holds no other one is a dotfile, not an
  // extension: ".env" has no suffix.
  if (dot <= 0 || dot === text.length - 1) return "";
  return text.slice(dot).toLowerCase();
}

function kindOf(name, folder = false) {
  if (folder) return FOLDER;
  const extension = extensionOf(name);
  if (!extension) return "other";
  for (const [kind, list] of Object.entries(KINDS))
    if (list.includes(extension)) return kind;
  return "other";
}

// The short word a row shows in its badge: DIR, PDF, PNG, EXE.
function badgeOf(name, folder = false) {
  if (folder) return "DIR";
  const extension = extensionOf(name);
  if (!extension) return "FILE";
  return extension.slice(1).toUpperCase().slice(0, 4);
}

function humanSize(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return "";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let left = value;
  let unit = 0;
  while (left >= 1024 && unit < units.length - 1) {
    left /= 1024;
    unit += 1;
  }
  return (unit === 0 ? Math.round(left) : left.toFixed(1)) + " " + units[unit];
}

function plural(count, word) {
  return count + " " + word + (count === 1 ? "" : "s");
}

// When it was last written, in the words a person uses for it. A folder is
// read by the clock on this computer, so "14:32" means the same thing to the
// window and to the person looking at it.
function when(at, now = Date.now()) {
  const time = Number(at);
  if (!Number.isFinite(time) || time <= 0) return "";
  const date = new Date(time);
  const today = new Date(now);
  const sameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();
  const clock =
    String(date.getHours()).padStart(2, "0") +
    ":" +
    String(date.getMinutes()).padStart(2, "0");
  if (sameDay) return now - time < 60_000 ? "just now" : clock;
  const yesterday = new Date(now - 86_400_000);
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  )
    return "yesterday " + clock;
  const day = String(date.getDate()).padStart(2, "0");
  const month = date.toLocaleString("en", { month: "short" });
  return date.getFullYear() === today.getFullYear()
    ? day + " " + month
    : day + " " + month + " " + date.getFullYear();
}

const SORTS = ["name", "size", "when", "kind"];

// Folders first, always: that is how a person reads a folder, and a sort by
// size or date does not change where the folders are.
function sortEntries(rows, { by = "name", dir = 1 } = {}) {
  const key = SORTS.includes(by) ? by : "name";
  const step = dir === -1 ? -1 : 1;
  const name = (row) => String(row?.name || "").toLowerCase();
  const compare = (a, b) => {
    if (key === "size") return (Number(a?.size) || 0) - (Number(b?.size) || 0);
    if (key === "when") return (Number(a?.at) || 0) - (Number(b?.at) || 0);
    if (key === "kind") {
      const left = kindOf(a?.name, a?.folder);
      const right = kindOf(b?.name, b?.folder);
      if (left !== right) return left < right ? -1 : 1;
    }
    return name(a).localeCompare(name(b), "en", { numeric: true, sensitivity: "base" });
  };
  return (rows || [])
    .filter(Boolean)
    .slice()
    .sort((a, b) => {
      const left = a.folder ? 0 : 1;
      const right = b.folder ? 0 : 1;
      if (left !== right) return left - right;
      return compare(a, b) * step;
    });
}

function matchQuery(rows, query) {
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) return (rows || []).slice();
  return (rows || []).filter((row) =>
    String(row?.name || "").toLowerCase().includes(needle),
  );
}

function totalBytes(rows) {
  return (rows || []).reduce(
    (total, row) => total + (row?.folder ? 0 : Number(row?.size) || 0),
    0,
  );
}

// What a name may be. A file name is not a path and not a sentence: the answer
// says which rule it broke, so the window can put it under the box.
function validName(name) {
  const text = String(name ?? "").trim();
  if (!text) return { ok: false, reason: "A name cannot be empty." };
  if (text === "." || text === "..")
    return { ok: false, reason: "That name already means this folder or its parent." };
  if (text.length > 120) return { ok: false, reason: "That name is too long." };
  if (ILLEGAL.test(text))
    return { ok: false, reason: 'A name cannot hold \\ / : * ? " < > |.' };
  if (/[. ]$/.test(text))
    return { ok: false, reason: "A name cannot end with a dot or a space." };
  if (DEVICES.test(text))
    return { ok: false, reason: "Windows keeps that name for a device." };
  return { ok: true, name: text };
}

// Nothing in this app overwrites a file. A name that is taken gets a number,
// the way a second photo of the same thing does: report (2).txt.
function freeName(name, taken) {
  const check = validName(name);
  if (!check.ok) throw Error(check.reason);
  const has = (candidate) =>
    taken instanceof Set
      ? taken.has(candidate.toLowerCase())
      : (taken || []).some((item) => String(item).toLowerCase() === candidate.toLowerCase());
  if (!has(check.name)) return check.name;
  const dot = check.name.lastIndexOf(".");
  const split = dot > 0 ? dot : check.name.length;
  const base = check.name.slice(0, split);
  const extension = check.name.slice(split);
  for (let copy = 2; copy <= 999; copy += 1) {
    const candidate = base + " (" + copy + ")" + extension;
    if (!has(candidate)) return candidate;
  }
  throw Error("There are too many copies of that name already.");
}

// The folder above this one, or nothing at the top of a drive.
function parentOf(dir) {
  const text = String(dir || "");
  if (!text) return null;
  const windows = /^[a-zA-Z]:/.test(text);
  const clean = text.replace(/[\\/]+$/, "");
  if (!clean) return null;
  if (windows && /^[a-zA-Z]:$/.test(clean)) return null;
  const cut = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  if (cut < 0) return null;
  const head = clean.slice(0, cut);
  if (!head) return windows ? null : "/";
  if (windows && /^[a-zA-Z]:$/.test(head)) return head + "\\";
  return head;
}

// The path as the pieces a person can click: C: › Users › Dhairy › Downloads.
function crumbs(dir) {
  const text = String(dir || "").replace(/[\\/]+$/, "");
  if (!text) return [];
  const windows = /^[a-zA-Z]:/.test(text);
  const separator = windows ? "\\" : "/";
  const parts = text.split(/[\\/]+/).filter(Boolean);
  const pieces = [];
  let built = "";
  for (const part of parts) {
    built = built ? built + separator + part : part;
    pieces.push({ label: part, path: windows && pieces.length === 0 ? built + "\\" : built });
  }
  if (!windows && !pieces.length) return [{ label: "/", path: "/" }];
  if (!windows && pieces.length) pieces.unshift({ label: "/", path: "/" });
  return pieces;
}

// One line about what is in the folder, for the bottom of the window.
function summary(rows) {
  const list = rows || [];
  if (!list.length) return "This folder is empty.";
  const folders = list.filter((row) => row?.folder).length;
  const files = list.length - folders;
  const size = humanSize(totalBytes(list));
  return [
    plural(list.length, "item"),
    plural(folders, "folder"),
    plural(files, "file"),
    files ? size : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

// The question the window asks before something is thrown away. A move to the
// Recycle Bin can be undone; a permanent delete cannot, and says so.
function questionFor({ name, folder = false, permanent = false, count = 1 } = {}) {
  const what =
    count > 1 ? count + " items" : '"' + String(name || "this") + '"';
  if (permanent)
    return "Delete " + what + (folder ? " and everything inside it" : "") + " for good? This cannot be undone.";
  return (
    "Move " +
    what +
    (folder ? " and everything inside it" : "") +
    " to the Recycle Bin?"
  );
}

const api = {
  FOLDER,
  KINDS,
  SORTS,
  DEVICES,
  extensionOf,
  kindOf,
  badgeOf,
  humanSize,
  plural,
  when,
  sortEntries,
  matchQuery,
  totalBytes,
  validName,
  freeName,
  runsOnOpen,
  runQuestion,
  parentOf,
  crumbs,
  summary,
  questionFor,
};

// The same object in the page and in a test.
if (typeof window !== "undefined") window.ExplorerCore = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
