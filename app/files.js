// File actions that do not need a shell. The shell can do all of this, but a
// shell command is a sentence the model has to write correctly; these are the
// four things he asks for most, done the same way every time.
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");

// Text that comes back to the model, and the most it will read from one file.
const MAX_TEXT = 120_000;
const MAX_LIST = 400;
const MAX_FIND = 200;

// A file the app must never delete or overwrite, whatever it is asked.
const PROTECTED = [
  "windows",
  "program files",
  "program files (x86)",
  "programdata",
  "system32",
  "etc",
  "usr",
  "bin",
  "sbin",
  "system",
  "library",
];

// Folders that are read, never written, unless the path is explicitly a file
// inside a folder he owns. The check is on the first two levels only: the
// whole drive is not off limits, Windows itself is.
function protectedPath(target) {
  const parts = path
    .resolve(target)
    .split(path.sep)
    .filter(Boolean)
    .map((part) => part.toLowerCase());
  // C:\Windows, C:\Program Files\..., /etc/..., /usr/...
  if (parts.length >= 2 && PROTECTED.includes(parts[1])) return true;
  if (parts.length >= 1 && PROTECTED.includes(parts[0]) && !/^[a-z]:$/.test(parts[0]))
    return true;
  return false;
}

function expand(target) {
  let text = String(target || "").trim();
  if (!text) throw Error("Name a file or a folder.");
  text = text.replace(/^~(?=$|[\\/])/, os.homedir());
  text = text.replace(/%([A-Za-z_]+)%/g, (all, name) =>
    process.env[name] ? process.env[name] : all,
  );
  if (/^file:\/\//i.test(text)) {
    try {
      return require("node:url").fileURLToPath(text);
    } catch {
      throw Error("That is not a file address I can open.");
    }
  }
  return path.resolve(text);
}

function human(bytes) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = Number(bytes) || 0;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return (unit === 0 ? Math.round(value) : value.toFixed(1)) + " " + units[unit];
}

const BINARY = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico", ".tif", ".tiff",
  ".heic", ".mp3", ".wav", ".m4a", ".ogg", ".flac", ".mp4", ".mkv", ".mov",
  ".avi", ".webm", ".zip", ".7z", ".rar", ".gz", ".tar", ".exe", ".dll", ".msi",
  ".pdf", ".docx", ".xlsx", ".pptx", ".psd", ".db", ".sqlite",
]);

// What a folder holds, newest first, with sizes: the answer to "what is in my
// Downloads" without a shell.
async function list(target, { limit = 100 } = {}) {
  const dir = expand(target);
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const rows = [];
  // Newest first means newest of the whole folder, not newest of whichever
  // hundred the file system happened to list first. Read a bounded slice of
  // names, sort by time, then cut to the limit asked for.
  const wanted = Math.min(limit, MAX_LIST);
  // Sorting by time needs the times, so a bounded slice of the folder is read:
  // two thousand entries is every folder a person keeps, and the count says
  // when there were more.
  const examined = entries.slice(0, Math.max(wanted, 2000));
  for (const entry of examined) {
    if (entry.name.startsWith(".") && entry.name !== ".env") continue;
    const full = path.join(dir, entry.name);
    let size = 0;
    let at = 0;
    try {
      const stat = await fs.stat(full);
      size = stat.size;
      at = stat.mtimeMs;
    } catch {
      continue;
    }
    rows.push({
      name: entry.name,
      path: full,
      folder: entry.isDirectory(),
      size,
      at,
    });
  }
  rows.sort((a, b) => Number(b.folder) - Number(a.folder) || b.at - a.at);
  const kept = rows.slice(0, wanted);
  return {
    dir,
    count: kept.length,
    total: entries.length,
    truncated: entries.length > examined.length,
    entries: kept,
  };
}

// A name, a part of one, or a type: "the pdf about the lease", "*.png".
async function find(target, wanted, { limit = 60 } = {}) {
  const root = expand(target);
  const needle = String(wanted || "").toLowerCase().trim();
  if (!needle) throw Error("Say what to look for.");
  const extension = needle.startsWith("*.")
    ? needle.slice(1)
    : needle.startsWith(".")
      ? needle
      : null;
  const hits = [];
  const queue = [root];
  let seen = 0;
  while (queue.length && hits.length < Math.min(limit, MAX_FIND) && seen < 20000) {
    const dir = queue.shift();
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      seen++;
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        queue.push(full);
        continue;
      }
      const name = entry.name.toLowerCase();
      const match = extension
        ? name.endsWith(extension)
        : name.includes(needle);
      if (!match) continue;
      let size = 0;
      let at = 0;
      try {
        const stat = await fs.stat(full);
        size = stat.size;
        at = stat.mtimeMs;
      } catch {
        continue;
      }
      hits.push({ name: entry.name, path: full, size, at });
      if (hits.length >= Math.min(limit, MAX_FIND)) break;
    }
  }
  hits.sort((a, b) => b.at - a.at);
  return { root, count: hits.length, entries: hits };
}

// The words in a text file, capped. A picture or a program is refused with a
// sentence he can act on instead of a screenful of noise.
async function read(target, { maxChars = MAX_TEXT } = {}) {
  const file = expand(target);
  const stat = await fs.stat(file);
  if (stat.isDirectory()) throw Error("That is a folder, not a file.");
  const extension = path.extname(file).toLowerCase();
  if (BINARY.has(extension))
    throw Error(
      "That is not a text file. " +
        (extension === ".pdf"
          ? "Ask me to read the PDF instead."
          : "I can open it in its own program."),
    );
  if (stat.size > 8_000_000) throw Error("That file is too large to read in full.");
  const text = await fs.readFile(file, "utf8");
  const clipped = text.length > maxChars ? text.slice(0, maxChars) : text;
  const body = text.replace(/\n$/, "");
  return {
    path: file,
    bytes: stat.size,
    lines: body ? body.split("\n").length : 0,
    truncated: text.length > maxChars,
    text: clipped,
  };
}

async function write(target, text, { append = false } = {}) {
  const file = expand(target);
  if (protectedPath(file)) throw Error("I do not write inside " + path.dirname(file) + ".");
  await fs.mkdir(path.dirname(file), { recursive: true });
  if (append) await fs.appendFile(file, String(text ?? ""), "utf8");
  else await fs.writeFile(file, String(text ?? ""), "utf8");
  const stat = await fs.stat(file);
  return { path: file, bytes: stat.size, appended: !!append };
}

async function makeFolder(target) {
  const dir = expand(target);
  if (protectedPath(dir)) throw Error("I do not make folders there.");
  await fs.mkdir(dir, { recursive: true });
  return { path: dir };
}

async function copy(from, to) {
  const source = expand(from);
  let target = expand(to);
  const stat = await fs.stat(source);
  // Copied into a folder that already exists, it keeps its own name there.
  const into = await fs.stat(target).catch(() => null);
  if (into?.isDirectory()) target = path.join(target, path.basename(source));
  if (protectedPath(target)) throw Error("I do not write there.");
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.cp(source, target, { recursive: true, errorOnExist: false });
  return { from: source, to: target, folder: stat.isDirectory() };
}

async function move(from, to) {
  const source = expand(from);
  let target = expand(to);
  if (protectedPath(source) || protectedPath(target))
    throw Error("I do not move files there.");
  const stat = await fs.stat(source);
  // A folder moved onto a folder that already has its name goes inside it.
  if (stat.isDirectory() && (await fs.stat(target).catch(() => null))?.isDirectory())
    target = path.join(target, path.basename(source));
  await fs.mkdir(path.dirname(target), { recursive: true });
  try {
    await fs.rename(source, target);
  } catch {
    // Across drives a rename fails; copy then remove is the same outcome.
    await fs.cp(source, target, { recursive: true });
    await fs.rm(source, { recursive: true, force: true });
  }
  return { from: source, to: target, folder: stat.isDirectory() };
}

async function rename(target, name) {
  const file = expand(target);
  if (protectedPath(file)) throw Error("I do not rename files there.");
  const clean = String(name || "").trim();
  if (!clean || /[\\/:*?"<>|\p{Cc}]/u.test(clean) || clean === "." || clean === "..")
    throw Error("That is not a name I can give a file.");
  const next = path.join(path.dirname(file), clean);
  if (next === file) return { path: file, renamed: false };
  await fs.rename(file, next);
  return { path: next, renamed: true };
}

// Deleting is the one action that asks first, every time, outside hands-free.
async function remove(target) {
  const file = expand(target);
  if (protectedPath(file)) throw Error("I do not delete anything there.");
  if (path.parse(file).root === file)
    throw Error("I will not delete a whole drive.");
  const stat = await fs.stat(file);
  await fs.rm(file, { recursive: true, force: false });
  return {
    path: file,
    folder: stat.isDirectory(),
    bytes: stat.isDirectory() ? 0 : stat.size,
  };
}

module.exports = {
  list,
  find,
  read,
  write,
  makeFolder,
  copy,
  move,
  rename,
  remove,
  expand,
  human,
  protectedPath,
  MAX_TEXT,
};
