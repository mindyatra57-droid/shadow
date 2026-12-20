// The editor's head, with no window and no file open: which language a file is
// written in, how its text is coloured, where the cursor is, what a find
// matched, and whether the file changed underneath the person editing it. The
// page draws what this returns; a test can read the same tokens.

// The words that are coloured as part of the language, per language. A word
// that is not here is ordinary text, which is the right default: a wrong colour
// is worse than no colour.
const KEYWORDS = {
  javascript:
    "const let var function return if else for while do switch case break continue class extends new this import export from default async await try catch finally throw typeof instanceof delete void yield of in null true false undefined super static get set",
  typescript:
    "const let var function return if else for while do switch case break continue class extends new this import export from default async await try catch finally throw typeof instanceof delete void yield of in null true false undefined super static get set interface type enum implements declare readonly public private protected namespace as satisfies",
  python:
    "def return if elif else for while break continue class import from as pass try except finally raise with yield lambda global nonlocal assert del in is not and or None True False async await self",
  shell:
    "if then else elif fi for while do done case esac function return exit echo cd export local set unset source sudo read shift",
  powershell:
    "if else elseif foreach for while function return param begin process end try catch finally throw exit write-host write-output get-childitem set-location new-item remove-item copy-item move-item",
  c:
    "int char float double void long short signed unsigned struct union enum typedef static const return if else for while do switch case break continue goto sizeof extern volatile register inline",
  cpp:
    "int char float double void long short signed unsigned struct union enum typedef static const return if else for while do switch case break continue goto sizeof extern volatile register inline class public private protected namespace template typename using new delete virtual override nullptr true false auto",
  java:
    "public private protected class interface extends implements static final void int long double float char boolean new return if else for while switch case break continue try catch finally throw throws import package this super null true false String",
  csharp:
    "public private protected class interface struct static readonly void int long double float char bool string var new return if else for foreach while switch case break continue try catch finally throw using namespace null true false async await",
  go:
    "package import func var const type struct interface map chan go defer return if else for range switch case break continue nil true false",
  rust:
    "fn let mut const struct enum impl trait pub use mod match if else for while loop return break continue where self Self Some None Ok Err true false",
  sql:
    "select from where insert into values update set delete create table drop alter join left right inner outer on group by order having limit offset as and or not null distinct count sum avg min max",
  json: "true false null",
};

// How a language is written: which comment marks it has, which quotes, and
// which family of grammar colours it.
const SYNTAX = {
  javascript: { family: "c", line: ["//"], block: ["/*", "*/"], quotes: ["\"", "'", "`"] },
  typescript: { family: "c", line: ["//"], block: ["/*", "*/"], quotes: ["\"", "'", "`"] },
  c: { family: "c", line: ["//"], block: ["/*", "*/"], quotes: ["\"", "'"] },
  cpp: { family: "c", line: ["//"], block: ["/*", "*/"], quotes: ["\"", "'"] },
  java: { family: "c", line: ["//"], block: ["/*", "*/"], quotes: ["\"", "'"] },
  csharp: { family: "c", line: ["//"], block: ["/*", "*/"], quotes: ["\"", "'"] },
  go: { family: "c", line: ["//"], block: ["/*", "*/"], quotes: ["\"", "`"] },
  rust: { family: "c", line: ["//"], block: ["/*", "*/"], quotes: ["\"", "'"] },
  json: { family: "c", line: ["//"], block: ["/*", "*/"], quotes: ["\""] },
  python: { family: "hash", line: ["#"], block: null, quotes: ["\"", "'"] },
  shell: { family: "hash", line: ["#"], block: null, quotes: ["\"", "'"] },
  powershell: { family: "hash", line: ["#"], block: ["<#", "#>"], quotes: ["\"", "'"] },
  ruby: { family: "hash", line: ["#"], block: null, quotes: ["\"", "'"] },
  yaml: { family: "hash", line: ["#"], block: null, quotes: ["\"", "'"] },
  toml: { family: "hash", line: ["#"], block: null, quotes: ["\"", "'"] },
  ini: { family: "hash", line: ["#", ";"], block: null, quotes: ["\"", "'"] },
  sql: { family: "hash", line: ["--"], block: ["/*", "*/"], quotes: ["'", "\""] },
  css: { family: "css", line: [], block: ["/*", "*/"], quotes: ["\"", "'"] },
  html: { family: "markup", line: [], block: ["<!--", "-->"], quotes: ["\"", "'"] },
  markdown: { family: "markdown", line: [], block: null, quotes: [] },
  text: { family: "text", line: [], block: null, quotes: [] },
};

const BY_EXTENSION = {
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".jsx": "javascript",
  ".ts": "typescript",
  ".tsx": "typescript",
  ".json": "json",
  ".py": "python",
  ".sh": "shell",
  ".bash": "shell",
  ".zsh": "shell",
  ".bat": "shell",
  ".cmd": "shell",
  ".ps1": "powershell",
  ".c": "c",
  ".h": "c",
  ".cpp": "cpp",
  ".hpp": "cpp",
  ".cc": "cpp",
  ".java": "java",
  ".cs": "csharp",
  ".go": "go",
  ".rs": "rust",
  ".rb": "ruby",
  ".html": "html",
  ".htm": "html",
  ".xml": "html",
  ".svg": "html",
  ".vue": "html",
  ".css": "css",
  ".scss": "css",
  ".less": "css",
  ".md": "markdown",
  ".markdown": "markdown",
  ".yml": "yaml",
  ".yaml": "yaml",
  ".toml": "toml",
  ".ini": "ini",
  ".cfg": "ini",
  ".conf": "ini",
  ".env": "ini",
  ".properties": "ini",
  ".sql": "sql",
  ".txt": "text",
  ".log": "text",
};

// A file the editor will not open as text. A picture opened as text is a
// screenful of noise, so it is refused with a sentence instead.
const BINARY = [
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico", ".tif", ".tiff",
  ".heic", ".avif", ".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac", ".mp4",
  ".mkv", ".mov", ".avi", ".webm", ".zip", ".7z", ".rar", ".gz", ".tar",
  ".exe", ".dll", ".msi", ".so", ".dylib", ".class", ".jar", ".pdf", ".docx",
  ".xlsx", ".pptx", ".psd", ".db", ".sqlite", ".woff", ".woff2", ".ttf",
  ".otf", ".apk", ".iso", ".bin", ".dat",
];

function extensionOf(name) {
  const text = String(name || "");
  const dot = text.lastIndexOf(".");
  if (dot <= 0) return "";
  return text.slice(dot).toLowerCase();
}

function nameOf(target) {
  const text = String(target || "").replace(/[\\/]+$/, "");
  const cut = Math.max(text.lastIndexOf("/"), text.lastIndexOf("\\"));
  return cut < 0 ? text : text.slice(cut + 1);
}

function languageOf(target) {
  return BY_EXTENSION[extensionOf(nameOf(target))] || "text";
}

function isBinaryName(target) {
  return BINARY.includes(extensionOf(nameOf(target)));
}

function trimBom(text) {
  return String(text ?? "").replace(/^\uFEFF/, "");
}

function looksBinary(text) {
  return String(text ?? "").slice(0, 8000).includes("\u0000");
}

// Windows files end their lines with \r\n and everything else with \n. The
// box on screen always uses \n, so the file's own endings are remembered and
// put back on save: editing a file must not rewrite every line in it.
function detectEol(text) {
  return String(text ?? "").includes("\r\n") ? "\r\n" : "\n";
}

function toEol(text, eol) {
  const body = String(text ?? "").replace(/\r\n/g, "\n");
  return eol === "\r\n" ? body.replace(/\n/g, "\r\n") : body;
}

function countLines(text) {
  const body = String(text ?? "");
  if (!body) return 1;
  let lines = 1;
  for (let i = 0; i < body.length; i++) if (body[i] === "\n") lines += 1;
  return lines;
}

// One-based line and column for a caret position, which is what the status bar
// shows and what a person says out loud.
function lineCol(text, index) {
  const body = String(text ?? "");
  const at = Math.max(0, Math.min(body.length, Number(index) || 0));
  let line = 1;
  let start = 0;
  for (let i = 0; i < at; i++)
    if (body[i] === "\n") {
      line += 1;
      start = i + 1;
    }
  return { line, column: at - start + 1 };
}

// Two spaces at the start of every line the selection touches, which is what a
// Tab means when a block of text is selected.
function indent(text, start, end, size = 2) {
  const body = String(text ?? "");
  const pad = " ".repeat(Math.max(1, size));
  const from = Math.max(0, Math.min(body.length, Number(start) || 0));
  const to = Math.max(from, Math.min(body.length, Number(end) || from));
  const lineStart = body.lastIndexOf("\n", from - 1) + 1;
  const block = body.slice(lineStart, to);
  if (!block.includes("\n")) {
    const next = body.slice(0, from) + pad + body.slice(from);
    return { text: next, start: from + pad.length, end: from + pad.length };
  }
  const shifted = block.replace(/(^|\n)(?=.)/g, "$1" + pad);
  const added = shifted.length - block.length;
  return { text: body.slice(0, lineStart) + shifted + body.slice(to), start: from + pad.length, end: to + added };
}

// Every match of a search, and the first one at or after where the caret is,
// wrapping to the top so pressing find again keeps moving.
function find(text, query, from = 0) {
  const body = String(text ?? "");
  const needle = String(query ?? "");
  if (!needle) return { count: 0, index: -1 };
  const spots = [];
  let at = body.indexOf(needle);
  while (at !== -1 && spots.length < 1000) {
    spots.push(at);
    at = body.indexOf(needle, at + Math.max(1, needle.length));
  }
  if (!spots.length) return { count: 0, index: -1 };
  const after = Number(from) || 0;
  const next = spots.find((spot) => spot >= after) ?? spots[0];
  return { count: spots.length, index: next };
}

// A file changed on disk while it was open. Size or the moment it was written:
// either one moving means the version in the window is not the file any more.
function changedSince(opened, now) {
  if (!opened || !now) return false;
  return (
    Number(opened.size) !== Number(now.size) ||
    Number(opened.mtimeMs) !== Number(now.mtimeMs)
  );
}

// Tokens are what the page colours. Every token is a run of text with one
// meaning: plain, comment, string, number, keyword, tag, attr, key, punct.
function emitInto(lines, type, value) {
  const text = String(value ?? "");
  if (!text) return;
  const parts = text.split("\n");
  for (let i = 0; i < parts.length; i++) {
    if (i > 0) lines.push([]);
    if (parts[i]) lines[lines.length - 1].push({ t: type, v: parts[i] });
  }
}

function scanMarkup(source, rules) {
  const lines = [[]];
  const push = (type, value) => emitInto(lines, type, value);
  let i = 0;
  while (i < source.length) {
    const rest = source.slice(i);
    if (rest.startsWith("<!--")) {
      const end = source.indexOf("-->", i + 4);
      const stop = end < 0 ? source.length : end + 3;
      push("comment", source.slice(i, stop));
      i = stop;
      continue;
    }
    if (source[i] === "<") {
      const end = source.indexOf(">", i);
      const stop = end < 0 ? source.length : end + 1;
      const tag = source.slice(i, stop);
      // Inside a tag: the name, then attributes, with their quoted values.
      const match = /^<\/?\s*([A-Za-z][\w:-]*)?/.exec(tag);
      const name = match && match[1];
      push("punct", "<");
      if (tag.startsWith("</")) push("punct", "/");
      let at = match ? match[0].length : 1;
      if (name) push("tag", name);
      const inner = tag.slice(at, tag.endsWith(">") ? -1 : undefined);
      let k = 0;
      while (k < inner.length) {
        const piece = /^(\s*)([A-Za-z_:][\w:.-]*)?(\s*=\s*)?("[^"]*"|'[^']*')?/.exec(inner.slice(k));
        if (!piece || !piece[0]) {
          push("plain", inner[k]);
          k += 1;
          continue;
        }
        if (piece[1]) push("plain", piece[1]);
        if (piece[2]) push("attr", piece[2]);
        if (piece[3]) push("punct", piece[3]);
        if (piece[4]) push("string", piece[4]);
        k += piece[0].length;
      }
      if (tag.endsWith(">")) push("punct", ">");
      i = stop;
      continue;
    }
    const next = source.indexOf("<", i + 1);
    const stop = next < 0 ? source.length : next;
    push("plain", source.slice(i, stop));
    i = stop;
  }
  return lines;
}

function scanMarkdown(source) {
  const lines = [];
  for (const raw of source.split("\n")) {
    const line = [];
    const heading = /^(#{1,6}\s+)(.*)$/.exec(raw);
    if (heading) {
      line.push({ t: "heading", v: heading[1] + heading[2] });
      lines.push(line);
      continue;
    }
    const pattern = /(`[^`]*`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(\[[^\]]*\]\([^)]*\))/g;
    let last = 0;
    let hit;
    while ((hit = pattern.exec(raw))) {
      if (hit.index > last) line.push({ t: "plain", v: raw.slice(last, hit.index) });
      if (hit[1]) line.push({ t: "code", v: hit[1] });
      else if (hit[2]) line.push({ t: "bold", v: hit[2] });
      else if (hit[3]) line.push({ t: "bold", v: hit[3] });
      else line.push({ t: "string", v: hit[4] });
      last = hit.index + hit[0].length;
    }
    if (last < raw.length) line.push({ t: "plain", v: raw.slice(last) });
    lines.push(line.length ? line : [{ t: "plain", v: "" }]);
  }
  return lines;
}

function scanPlain(source) {
  return String(source ?? "")
    .split("\n")
    .map((line) => (line ? [{ t: "plain", v: line }] : [{ t: "plain", v: "" }]));
}

function tokenize(text, language = "text") {
  const source = trimBom(text);
  const rules = SYNTAX[language] || SYNTAX.text;
  if (rules.family === "markup") return scanMarkup(source, rules);
  if (rules.family === "markdown") return scanMarkdown(source);
  if (rules.family === "text") return scanPlain(source);
  const words = new Set((KEYWORDS[language] || "").split(/\s+/).filter(Boolean));
  const lines = [[]];
  const push = (type, value) => emitInto(lines, type, value);
  let i = 0;
  while (i < source.length) {
    const rest = source.slice(i);
    if (rules.block && rest.startsWith(rules.block[0])) {
      const end = source.indexOf(rules.block[1], i + rules.block[0].length);
      const stop = end < 0 ? source.length : end + rules.block[1].length;
      push("comment", source.slice(i, stop));
      i = stop;
      continue;
    }
    const comment = rules.line.find((mark) => rest.startsWith(mark));
    if (comment) {
      const end = source.indexOf("\n", i);
      const stop = end < 0 ? source.length : end;
      push("comment", source.slice(i, stop));
      i = stop;
      continue;
    }
    const quote = rules.quotes.find((mark) => rest.startsWith(mark));
    if (quote) {
      let at = i + quote.length;
      while (at < source.length) {
        if (source[at] === "\\") {
          at += 2;
          continue;
        }
        if (source.startsWith(quote, at)) {
          at += quote.length;
          break;
        }
        if (source[at] === "\n" && quote !== "`") break;
        at += 1;
      }
      const value = source.slice(i, at);
      // In JSON, and in a CSS rule, a string in front of a colon is a name.
      const after = source.slice(at).match(/^\s*:/);
      push(after && (language === "json" || rules.family === "css") ? "key" : "string", value);
      i = at;
      continue;
    }
    if (/[0-9]/.test(source[i]) && !/[\w$]/.test(source[i - 1] || "")) {
      const number = /^(?:0x[0-9a-f]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i.exec(rest);
      if (number) {
        push("number", number[0]);
        i += number[0].length;
        continue;
      }
    }
    if (/[A-Za-z_$@]/.test(source[i])) {
      const word = /^[\w$@-]+/.exec(rest)[0];
      push(words.has(word) || words.has(word.toLowerCase()) ? "keyword" : "plain", word);
      i += word.length;
      continue;
    }
    if (/\s/.test(source[i])) {
      let at = i;
      while (at < source.length && /\s/.test(source[at])) at += 1;
      push("plain", source.slice(i, at));
      i = at;
      continue;
    }
    push("punct", source[i]);
    i += 1;
  }
  return lines.length ? lines : [[{ t: "plain", v: "" }]];
}

const api = {
  KEYWORDS,
  SYNTAX,
  BY_EXTENSION,
  BINARY,
  extensionOf,
  nameOf,
  languageOf,
  isBinaryName,
  trimBom,
  looksBinary,
  countLines,
  detectEol,
  toEol,
  lineCol,
  indent,
  find,
  changedSince,
  tokenize,
};

// The same object in the page and in a test.
if (typeof window !== "undefined") window.EditorCore = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
