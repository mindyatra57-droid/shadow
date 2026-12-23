// What Shadow remembers, kept in its own folders, one kind per folder.
//
// Not one blob: a task is not a conversation, a conversation is not a drawing,
// and a drawing needs its reference picture next to it so it can be looked at
// again months later. Each kind is an append-only file per month, so a bad line
// costs one entry and never the whole memory.
//
// Every line is sealed with the key the machine already keeps (Electron's
// safeStorage), so a memory folder copied off this PC is not a readable diary.
// A line written before that change has no seal and still reads: history is
// never thrown away to get encryption.
const fs = require("node:fs");
const path = require("node:path");
const localtime = require("./localtime");

// note, card, source and topic are what he writes down and what Shadow reads:
// they are kept with the same seal, in the same folder, and export with the rest.
const KINDS = ["task", "chat", "drawing", "site", "video", "note", "card", "source", "topic"];
const MAX_TEXT = 400;

function stamp(ms) {
  return localtime.monthOf(ms); // 2026-12
}
function day(ms) {
  return localtime.dayOf(ms);
}
function clip(value) {
  return String(value == null ? "" : value)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TEXT);
}

// Words that mean the same thing to him are matched as one: "reel" has to find
// the video he made, and "photo" has to find the picture. Not a dictionary,
// just the words this app's own entries use.
const SAME = [
  ["reel", "reels", "video", "videos", "clip", "clips", "footage", "movie", "film", "animate", "animation"],
  ["site", "sites", "website", "websites", "webpage", "web", "html", "portfolio"],
  ["picture", "pictures", "photo", "photos", "image", "images", "img", "screenshot", "wallpaper"],
  ["draw", "draws", "drawing", "drawings", "sketch", "sketches", "paint", "painting", "brush"],
  ["chat", "chats", "conversation", "conversations", "talk", "message", "messages", "said", "replied"],
  ["task", "tasks", "job", "jobs", "work", "request", "asked", "did", "done"],
  ["pdf", "pdfs", "document", "documents", "doc", "docs"],
  ["song", "songs", "music", "audio", "track", "tracks", "mp3"],
  ["app", "apps", "application", "applications"],
  ["note", "notes", "class", "classes", "lecture", "lectures", "study"],
  ["code", "coding", "script", "scripts", "program", "programs"],
];
const FAMILY = new Map();
SAME.forEach((words, index) => words.forEach((word) => FAMILY.set(word, index)));

function words(text) {
  return String(text == null ? "" : text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

// "reels", "reeling" and "reel" are one word to a person looking something up.
function stem(word) {
  const bare = String(word || "");
  for (const suffix of ["ing", "ies", "es", "ed", "s"]) {
    if (bare.length > suffix.length + 2 && bare.endsWith(suffix))
      return bare.slice(0, -suffix.length);
  }
  return bare;
}

function familyOf(word) {
  const key = stem(String(word || "").toLowerCase());
  if (FAMILY.has(key)) return FAMILY.get(key);
  return FAMILY.has(String(word || "").toLowerCase())
    ? FAMILY.get(String(word || "").toLowerCase())
    : null;
}

class Memory {
  // cipher: { seal(text) -> string, open(string) -> text }, or null when this
  // machine has no key. Without one the files stay readable, which is what the
  // app did before; nothing is lost either way.
  constructor({ root, clock = Date.now, cipher = null }) {
    this.root = root;
    this.clock = clock;
    this.cipher = cipher;
    // Lines this machine could not open in the last read: sealed with a key it
    // does not have, or written on another PC. Counted so the app can say so
    // instead of looking empty.
    this.unreadable = 0;
  }

  get encrypted() {
    return Boolean(this.cipher);
  }

  // How many remembered entries the last read could not open.
  get locked() {
    return this.unreadable;
  }

  folder(kind) {
    if (!KINDS.includes(kind)) throw Error("Unknown memory kind: " + kind);
    return path.join(this.root, kind);
  }

  file(kind, at = this.clock()) {
    return path.join(this.folder(kind), stamp(at) + ".jsonl");
  }

  // One line, sealed when there is a key. The version mark is what lets a line
  // written today sit next to one written before the seal existed.
  pack(record) {
    const text = JSON.stringify(record);
    if (!this.cipher) return text;
    return JSON.stringify({ v: 2, sealed: this.cipher.seal(text) });
  }

  // A line back into an entry. A line this machine cannot open is one lost
  // entry, the same as a half-written one.
  unpack(line) {
    let data;
    try {
      data = JSON.parse(line);
    } catch {
      return null;
    }
    if (!data || typeof data !== "object") return null;
    if (typeof data.sealed === "string") {
      if (!this.cipher) {
        this.unreadable++;
        return null;
      }
      try {
        data = JSON.parse(this.cipher.open(data.sealed));
      } catch {
        this.unreadable++;
        return null;
      }
    }
    return data && typeof data.at === "number" ? data : null;
  }

  // A file is replaced by writing beside it and renaming over it, so a crash
  // mid-write leaves the old file whole.
  replace(file, lines) {
    const temp = file + ".new";
    fs.writeFileSync(temp, lines.join("\n") + (lines.length ? "\n" : ""), {
      mode: 0o600,
    });
    fs.renameSync(temp, file);
  }

  // One line per entry. Written immediately: a crash loses nothing already
  // said, and a half-written last line is skipped when it is read back.
  add(kind, entry = {}) {
    const at = this.clock();
    const record = { at, ...entry };
    fs.mkdirSync(this.folder(kind), { recursive: true });
    fs.appendFileSync(this.file(kind, at), this.pack(record) + "\n", {
      mode: 0o600,
    });
    return record;
  }

  // The other half of something already written: the same line is rewritten
  // with the answer on it, so a conversation stays one record and not two
  // halves that cannot be put together again.
  amend(kind, at, patch = {}) {
    const file = this.file(kind, at);
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      return null;
    }
    let changed = null;
    const next = text
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        if (changed) return line;
        const record = this.unpack(line);
        if (!record || record.at !== at) return line;
        changed = { ...record, ...patch };
        return this.pack(changed);
      });
    if (!changed) return null;
    this.replace(file, next);
    return changed;
  }

  // Newest first, across every month this kind has.
  list(kind, { limit = 20, keepCount = false } = {}) {
    if (!keepCount) this.unreadable = 0;
    const folder = this.folder(kind);
    let names = [];
    try {
      names = fs
        .readdirSync(folder)
        .filter((name) => name.endsWith(".jsonl"))
        .sort();
    } catch {
      return [];
    }
    const out = [];
    for (const name of names.reverse()) {
      let text = "";
      try {
        text = fs.readFileSync(path.join(folder, name), "utf8");
      } catch {
        continue;
      }
      const lines = text.split("\n").filter(Boolean);
      for (const line of lines.reverse()) {
        const entry = this.unpack(line);
        if (entry) out.push(entry);
        if (out.length >= limit) return out;
      }
    }
    return out;
  }

  // "pehle maine kya banwaya tha" - a word or two, matched anywhere in the
  // entry. Every kind is searched unless one is named.
  find(text, { limit = 10, kinds = KINDS } = {}) {
    // One pass over every kind, so the count of unopenable entries is the whole
    // of what was looked at rather than the last kind alone.
    this.unreadable = 0;
    const wanted = clip(text).toLowerCase();
    if (!wanted) return [];
    const asked = words(wanted).filter((word) => word.length > 2);
    if (!asked.length) return [];
    const hits = [];
    for (const kind of kinds) {
      for (const entry of this.list(kind, { limit: 200, keepCount: true })) {
        const haystack = JSON.stringify(entry).toLowerCase();
        const tokens = new Set(words(haystack).map(stem));
        const families = new Set(
          words(haystack)
            .map(familyOf)
            .filter((family) => family !== null),
        );
        let score = 0;
        for (const word of asked) {
          if (tokens.has(stem(word))) {
            score += 2;
            continue;
          }
          const family = familyOf(word);
          if (family !== null && families.has(family)) {
            score += 1;
            continue;
          }
          // Names, spellings and other scripts: a plain substring still counts.
          if (haystack.includes(word)) score += 1;
        }
        if (score) hits.push({ kind, score, entry });
      }
    }
    hits.sort((a, b) => b.score - a.score || b.entry.at - a.entry.at);
    return hits.slice(0, limit);
  }

  // One entry goes for good, and only that one: the rest of the month's file is
  // written back untouched.
  remove(kind, at) {
    const file = this.file(kind, at);
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      return false;
    }
    const lines = text.split("\n").filter(Boolean);
    const kept = [];
    let gone = false;
    for (const line of lines) {
      const record = this.unpack(line);
      if (!gone && record && record.at === at) {
        gone = true;
        continue;
      }
      kept.push(line);
    }
    if (!gone) return false;
    this.replace(file, kept);
    return true;
  }

  // Everything, newest last, in one file he can keep or read elsewhere. This
  // file is plain: it is his own copy, outside the app's sealed folders.
  export(target) {
    this.unreadable = 0;
    const rows = [];
    for (const kind of KINDS) {
      let names = [];
      try {
        names = fs
          .readdirSync(this.folder(kind))
          .filter((name) => name.endsWith(".jsonl"))
          .sort();
      } catch {
        continue;
      }
      for (const name of names) {
        let text = "";
        try {
          text = fs.readFileSync(path.join(this.folder(kind), name), "utf8");
        } catch {
          continue;
        }
        for (const line of text.split("\n").filter(Boolean)) {
          const record = this.unpack(line);
          if (record) rows.push({ kind, ...record });
        }
      }
    }
    rows.sort((a, b) => a.at - b.at);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(
      target,
      JSON.stringify({ exported: this.clock(), entries: rows }, null, 2),
      { mode: 0o600 },
    );
    return { path: target, count: rows.length };
  }

  // The lines written before there was a key, sealed in place, once. Each file
  // is written beside itself and renamed, so an interrupted run leaves the
  // readable file rather than a half-sealed one.
  migrate() {
    if (!this.cipher) return { files: 0, lines: 0 };
    let files = 0;
    let lines = 0;
    for (const kind of KINDS) {
      let names = [];
      try {
        names = fs
          .readdirSync(this.folder(kind))
          .filter((name) => name.endsWith(".jsonl"))
          .sort();
      } catch {
        continue;
      }
      for (const name of names) {
        const file = path.join(this.folder(kind), name);
        let text = "";
        try {
          text = fs.readFileSync(file, "utf8");
        } catch {
          continue;
        }
        let sealed = 0;
        const out = [];
        for (const line of text.split("\n").filter(Boolean)) {
          let data;
          try {
            data = JSON.parse(line);
          } catch {
            out.push(line);
            continue;
          }
          if (data && typeof data.sealed === "string") {
            out.push(line);
            continue;
          }
          const record = this.unpack(line);
          if (!record) {
            out.push(line);
            continue;
          }
          out.push(this.pack(record));
          sealed++;
        }
        if (!sealed) continue;
        this.replace(file, out);
        files++;
        lines += sealed;
      }
    }
    return { files, lines };
  }

  // A drawing keeps its reference. The picture is copied in, so deleting the
  // original or clearing Downloads does not erase what it was drawn from.
  rememberDrawing({ reference, lines = 0, points = 0, app = "", note = "" }) {
    const at = this.clock();
    const entry = { lines, points, app: clip(app), note: clip(note) };
    if (reference && fs.existsSync(reference)) {
      const target = path.join(
        this.folder("drawing"),
        day(at),
        String(at) + "-reference" + path.extname(reference).toLowerCase(),
      );
      try {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(reference, target);
        entry.reference = target;
        entry.referenceName = path.basename(reference);
      } catch {
        entry.reference = "";
      }
    }
    return this.add("drawing", entry);
  }
}

module.exports = { Memory, KINDS };
