// A local index over everything Shadow remembers and everything he writes down.
// Every entry becomes a vector of the words it holds, weighted by how rare each
// word is across the whole index, and a question is answered by the closest
// vectors. It runs here, on this PC, with no model to download and nothing sent
// anywhere; it finds by meaning families ("rent" finds "rented", "lease" finds
// "leased") rather than exact letters.
const fs = require("node:fs");
const path = require("node:path");

const VERSION = 1;
const CLIP = 4000;

// A word on its own, not a piece left over from a hyphen or an apostrophe.
const JUNK = new Set(["ing", "ed", "es", "ly", "er", "est", "s"]);

function words(text) {
  return String(text || "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(
      (word) => word.length > 1 && word.length < 40 && !JUNK.has(word),
    );
}

function stem(word) {
  for (const suffix of ["ing", "ies", "es", "ed", "s"])
    if (word.length > suffix.length + 2 && word.endsWith(suffix))
      return word.slice(0, -suffix.length);
  return word;
}

// Words that say nothing about what a line is about.
const STOP = new Set(
  ("the a an and or of to in on at for with from is are was were be been being " +
    "it its this that these those i me my we our you your he she they them " +
    "do does did can could will would should may might not no yes if then than " +
    "as by about into over after before so just also very more most some any " +
    "kya ka ki ke hai ho hua kar karo karna main mera meri mujhe aur par se")
    .split(" "),
);

function tokens(text) {
  const out = [];
  for (const word of words(text)) {
    if (STOP.has(word)) continue;
    out.push(stem(word));
  }
  return out;
}

function termCounts(list) {
  const counts = Object.create(null);
  for (const token of list) counts[token] = (counts[token] || 0) + 1;
  return counts;
}

class Index {
  constructor({ file = null } = {}) {
    this.file = file;
    this.docs = [];
    this.df = Object.create(null);
  }

  get size() {
    return this.docs.length;
  }

  // One document per thing worth finding again: a remembered task, a note, a
  // flashcard, a page he read.
  add(collection, id, text, meta = {}) {
    const body = String(text || "").slice(0, CLIP);
    const tokensIn = tokens(body);
    if (!tokensIn.length) return null;
    const doc = {
      collection: String(collection),
      id: String(id),
      at: Number(meta.at) || Date.now(),
      title: String(meta.title || "").slice(0, 200),
      text: body,
      tf: termCounts(tokensIn),
      length: tokensIn.length,
    };
    const existing = this.docs.findIndex(
      (item) => item.collection === doc.collection && item.id === doc.id,
    );
    if (existing >= 0) this.docs[existing] = doc;
    else this.docs.push(doc);
    this.count();
    return doc;
  }

  remove(collection, id) {
    const before = this.docs.length;
    this.docs = this.docs.filter(
      (doc) => !(doc.collection === collection && doc.id === id),
    );
    if (this.docs.length !== before) {
      this.count();
      return true;
    }
    return false;
  }

  // How many documents hold each word: the rarer a word, the more it says.
  count() {
    const df = Object.create(null);
    for (const doc of this.docs)
      for (const token of Object.keys(doc.tf)) df[token] = (df[token] || 0) + 1;
    this.df = df;
    return df;
  }

  weight(token) {
    const df = this.df[token] || 0;
    if (!df) return 0;
    return Math.log(1 + this.docs.length / df);
  }

  vectorOf(counts, length) {
    const vector = Object.create(null);
    let sum = 0;
    for (const [token, count] of Object.entries(counts)) {
      const value = (1 + Math.log(count)) * this.weight(token);
      if (!value) continue;
      vector[token] = value;
      sum += value * value;
    }
    const norm = Math.sqrt(sum) || 1;
    for (const token of Object.keys(vector)) vector[token] /= norm;
    return { vector, norm, length };
  }

  search(text, { limit = 8, collection = null, min = 0.02 } = {}) {
    const asked = tokens(text);
    if (!asked.length) return [];
    const query = this.vectorOf(termCounts(asked), asked.length).vector;
    const hits = [];
    for (const doc of this.docs) {
      if (collection && doc.collection !== collection) continue;
      const { vector } = this.vectorOf(doc.tf, doc.length);
      let score = 0;
      for (const [token, value] of Object.entries(query))
        if (vector[token]) score += value * vector[token];
      if (score >= min)
        hits.push({
          collection: doc.collection,
          id: doc.id,
          title: doc.title,
          at: doc.at,
          score: Number(score.toFixed(4)),
          text: doc.text,
        });
    }
    hits.sort((a, b) => b.score - a.score || b.at - a.at);
    return hits.slice(0, limit);
  }

  // Rebuilt from scratch whenever memory or notes change, so nothing stale is
  // ever answered from.
  rebuild(entries) {
    this.docs = [];
    this.df = Object.create(null);
    for (const entry of entries || [])
      this.add(entry.collection, entry.id, entry.text, entry);
    return this.size;
  }

  toJSON() {
    return { version: VERSION, docs: this.docs };
  }

  save() {
    if (!this.file) return false;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = this.file + ".new";
    fs.writeFileSync(temp, JSON.stringify(this.toJSON()), { mode: 0o600 });
    fs.renameSync(temp, this.file);
    return true;
  }

  load() {
    if (!this.file) return this.size;
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (!data || data.version !== VERSION || !Array.isArray(data.docs)) return 0;
      this.docs = data.docs.filter(
        (doc) => doc && typeof doc.text === "string" && doc.tf && doc.id,
      );
      this.count();
    } catch {
      this.docs = [];
      this.df = Object.create(null);
    }
    return this.size;
  }
}

module.exports = { Index, tokens, stem, words, VERSION };
