// What he attaches to a request, turned into something the model can read.
//
// A file he hands over is not a path with a name: a ZIP is listed and its text
// read, a PDF is read page by page, a Word file is opened as the package it is,
// and a photo is handed to the model as a picture. Nothing here writes; it only
// reads what he chose and says plainly what could not be read.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const MAX_FILES = 6;
const MAX_BYTES = 40 * 1024 * 1024;
const MAX_TEXT = 12000;
const MAX_ENTRIES = 200;

const TEXTUAL = new Set([
  ".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".jsonl", ".log", ".yml",
  ".yaml", ".toml", ".ini", ".xml", ".html", ".htm", ".css", ".js", ".mjs", ".cjs",
  ".ts", ".tsx", ".jsx", ".py", ".java", ".c", ".h", ".cpp", ".cs", ".go", ".rs",
  ".rb", ".php", ".sh", ".bat", ".ps1", ".sql", ".srt", ".vtt",
]);
const IMAGES = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"]);

function extensionOf(name) {
  return (path.extname(String(name || "")) || "").toLowerCase();
}

function mimeOf(name) {
  const ext = extensionOf(name);
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".bmp") return "image/bmp";
  if (ext === ".pdf") return "application/pdf";
  if (ext === ".zip") return "application/zip";
  return "application/octet-stream";
}

// A ZIP, read far enough to list it and read the text inside it. The central
// directory is the index at the end of the file; entries are read from it.
function zipEntries(bytes) {
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66_000); i--)
    if (bytes.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw Error("That file is not a ZIP I can read.");
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  const entries = [];
  for (let i = 0; i < count && at + 46 <= bytes.length; i++) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) break;
    const method = bytes.readUInt16LE(at + 10);
    const compressed = bytes.readUInt32LE(at + 20);
    const size = bytes.readUInt32LE(at + 24);
    const nameLength = bytes.readUInt16LE(at + 28);
    const extraLength = bytes.readUInt16LE(at + 30);
    const commentLength = bytes.readUInt16LE(at + 32);
    const local = bytes.readUInt32LE(at + 42);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    entries.push({ name, method, compressed, size, local });
    at += 46 + nameLength + extraLength + commentLength;
    if (entries.length > 4000) break;
  }
  return entries;
}

function zipRead(bytes, entry, cap = 200_000) {
  const at = entry.local;
  // A damaged archive points its index at bytes that are not there. Reading
  // past the end must be "cannot read this entry", not an exception that
  // escapes the file reader.
  if (!Number.isInteger(at) || at < 0 || at + 30 > bytes.length) return null;
  if (bytes.readUInt32LE(at) !== 0x04034b50) return null;
  const nameLength = bytes.readUInt16LE(at + 26);
  const extraLength = bytes.readUInt16LE(at + 28);
  const start = at + 30 + nameLength + extraLength;
  if (start > bytes.length) return null;
  const body = bytes.subarray(start, start + entry.compressed);
  if (entry.method === 0) return body.subarray(0, cap);
  if (entry.method === 8) {
    try {
      return zlib.inflateRawSync(body, { maxOutputLength: cap });
    } catch {
      return null;
    }
  }
  return null;
}

// A Word or Excel file is a ZIP of XML: the words are in one part of it.
function documentText(bytes, name) {
  const ext = extensionOf(name);
  const wanted =
    ext === ".docx"
      ? ["word/document.xml"]
      : ext === ".xlsx"
        ? ["xl/sharedStrings.xml"]
        : ext === ".pptx"
          ? ["ppt/slides/slide1.xml"]
          : [];
  if (!wanted.length) return null;
  try {
    const entries = zipEntries(bytes);
    const parts = [];
    for (const entry of entries) {
      if (!wanted.includes(entry.name)) continue;
      const body = zipRead(bytes, entry);
      if (!body) continue;
      parts.push(
        body
          .toString("utf8")
          .replace(/<w:p[ >]/g, "\n<w:p ")
          .replace(/<[^>]+>/g, " ")
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/[ \t]+/g, " ")
          .replace(/\n{3,}/g, "\n\n")
          .trim(),
      );
    }
    return parts.length ? parts.join("\n\n") : null;
  } catch {
    return null;
  }
}

function clip(text, size = MAX_TEXT) {
  const clean = String(text || "").replace(/\u0000/g, "").trim();
  return clean.length > size ? clean.slice(0, size) + "\n[…the rest is cut off]" : clean;
}

function pdfText(file) {
  try {
    const core = require("./reader-core");
    const book = core.read(file, { maxText: MAX_TEXT });
    const pages = book.pages
      .filter((page) => page.text)
      .map((page) => "page " + page.number + ":\n" + page.text)
      .join("\n\n");
    return {
      text: clip(pages),
      note:
        book.scanned
          ? "It is a scan: the pages are pictures and carry no words I can read."
          : book.damaged
            ? "The file is incomplete: some pages are missing."
            : "",
    };
  } catch (error) {
    return { text: "", note: error.message };
  }
}

// One file, read as far as it can be. Never throws: a file that cannot be read
// is reported with the reason, because that is what he needs to know.
async function read(file) {
  const full = path.resolve(String(file || ""));
  const name = path.basename(full);
  const ext = extensionOf(name);
  const out = { name, path: full, kind: ext.replace(".", "") || "file", text: "", note: "", image: null, size: 0 };
  let stat;
  try {
    stat = fs.statSync(full);
  } catch {
    out.note = "There is no file at " + full + ".";
    return out;
  }
  out.size = stat.size;
  if (stat.size > MAX_BYTES) {
    out.note = "That file is larger than 40 MB, so I did not open it.";
    return out;
  }
  if (IMAGES.has(ext)) {
    try {
      const data = fs.readFileSync(full);
      out.image = { name, mime: mimeOf(name), dataUrl: "data:" + mimeOf(name) + ";base64," + data.toString("base64") };
      out.note = "A picture, " + Math.round(stat.size / 1024) + " KB.";
    } catch (error) {
      out.note = error.message;
    }
    return out;
  }
  if (ext === ".pdf") {
    const read = pdfText(full);
    out.text = read.text;
    out.note = read.note;
    return out;
  }
  if (ext === ".zip") {
    try {
      const bytes = fs.readFileSync(full);
      const entries = zipEntries(bytes).filter((entry) => !entry.name.endsWith("/"));
      const lines = entries.slice(0, MAX_ENTRIES).map((entry) => {
        const size = entry.size >= 1024 ? Math.round(entry.size / 1024) + " KB" : entry.size + " B";
        return "- " + entry.name + " (" + size + ")";
      });
      const inside = [];
      for (const entry of entries) {
        if (inside.length >= 8) break;
        if (!TEXTUAL.has(extensionOf(entry.name))) continue;
        const body = zipRead(bytes, entry, 40_000);
        if (!body) continue;
        const text = body.toString("utf8").trim();
        if (!text) continue;
        inside.push("--- " + entry.name + " ---\n" + clip(text, 2500));
      }
      out.text =
        "The ZIP holds " +
        entries.length +
        " file" +
        (entries.length === 1 ? "" : "s") +
        ":\n" +
        lines.join("\n") +
        (inside.length ? "\n\nWhat is inside, read out:\n" + inside.join("\n\n") : "");
      out.note = entries.length + " entries listed, " + inside.length + " read out.";
    } catch (error) {
      out.note = error.message;
    }
    return out;
  }
  const doc = documentText(fs.existsSync(full) ? fs.readFileSync(full) : Buffer.alloc(0), name);
  if (doc) {
    out.text = clip(doc);
    out.note = "Read from the document itself.";
    return out;
  }
  if (TEXTUAL.has(ext)) {
    try {
      out.text = clip(fs.readFileSync(full, "utf8"));
    } catch (error) {
      out.note = error.message;
    }
    return out;
  }
  out.note = "I can see the file, but its contents are not text I can read.";
  return out;
}

// Everything he attached, as one block for the model and the pictures to show it.
async function gather(files = []) {
  const list = (Array.isArray(files) ? files : [])
    .map((item) => (typeof item === "string" ? item : item && item.path))
    .filter(Boolean)
    .slice(0, MAX_FILES);
  if (!list.length) return { text: "", images: [], files: [] };
  const read = [];
  for (const file of list) read.push(await readOne(file));
  const blocks = read.map((item) => {
    const head = "File: " + item.name + " (" + (item.kind || "file") + ", " + human(item.size) + ")";
    const body = item.text
      ? "\n" + item.text
      : item.image
        ? "\n[the picture is attached]"
        : item.note
          ? "\n[" + item.note + "]"
          : "";
    return head + body;
  });
  return {
    text:
      "He attached " +
      read.length +
      " file" +
      (read.length === 1 ? "" : "s") +
      " with this request:\n\n" +
      blocks.join("\n\n"),
    images: read.filter((item) => item.image).map((item) => item.image),
    files: read.map((item) => ({ name: item.name, kind: item.kind, size: item.size, note: item.note, path: item.path })),
  };
}

async function readOne(file) {
  try {
    return await read(file);
  } catch (error) {
    return { name: path.basename(String(file)), path: String(file), kind: "file", text: "", note: error.message, image: null, size: 0 };
  }
}

function human(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / (1024 * 1024)).toFixed(1) + " MB";
}

module.exports = { gather, read, readOne, zipEntries, zipRead, documentText, mimeOf, extensionOf, MAX_FILES };
