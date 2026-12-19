// What Shadow remembers, kept in its own folders, one kind per folder.
//
// Not one blob: a task is not a conversation, a conversation is not a drawing,
// and a drawing needs its reference picture next to it so it can be looked at
// again months later. Each kind is an append-only file per month, so a bad line
// costs one entry and never the whole memory.
const fs = require("node:fs");
const path = require("node:path");

const KINDS = ["task", "chat", "drawing", "site", "video"];
const MAX_TEXT = 400;

function stamp(ms) {
  return new Date(ms).toISOString().slice(0, 7); // 2026-12
}
function day(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}
function clip(value) {
  return String(value == null ? "" : value)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TEXT);
}

class Memory {
  constructor({ root, clock = Date.now }) {
    this.root = root;
    this.clock = clock;
  }

  folder(kind) {
    if (!KINDS.includes(kind)) throw Error("Unknown memory kind: " + kind);
    return path.join(this.root, kind);
  }

  file(kind, at = this.clock()) {
    return path.join(this.folder(kind), stamp(at) + ".jsonl");
  }

  // One line per entry. Written immediately: a crash loses nothing already
  // said, and a half-written last line is skipped when it is read back.
  add(kind, entry = {}) {
    const at = this.clock();
    const record = { at, ...entry };
    fs.mkdirSync(this.folder(kind), { recursive: true });
    fs.appendFileSync(this.file(kind, at), JSON.stringify(record) + "\n", {
      mode: 0o600,
    });
    return record;
  }

  // Newest first, across every month this kind has.
  list(kind, { limit = 20 } = {}) {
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
        try {
          const entry = JSON.parse(line);
          if (entry && typeof entry.at === "number") out.push(entry);
        } catch {
          // A half-written line is one lost entry, not a lost memory.
        }
        if (out.length >= limit) return out;
      }
    }
    return out;
  }

  // "pehle maine kya banwaya tha" - a word or two, matched anywhere in the
  // entry. Every kind is searched unless one is named.
  find(text, { limit = 10, kinds = KINDS } = {}) {
    const wanted = clip(text).toLowerCase();
    if (!wanted) return [];
    const words = wanted.split(" ").filter((word) => word.length > 2);
    const hits = [];
    for (const kind of kinds) {
      for (const entry of this.list(kind, { limit: 200 })) {
        const haystack = JSON.stringify(entry).toLowerCase();
        const score = words.filter((word) => haystack.includes(word)).length;
        if (score) hits.push({ kind, score, entry });
      }
    }
    hits.sort((a, b) => b.score - a.score || b.entry.at - a.entry.at);
    return hits.slice(0, limit);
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
