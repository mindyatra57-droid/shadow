// The notes screen's head, with no window in it.
//
// A note is his own words: a title, the words themselves, the day it was
// written. Nothing here decides what a note is worth; it sorts, it searches,
// and it turns a saved entry into the row the screen shows.
const localtime = require("./localtime");
const MAX_TITLE = 120;
const MAX_BODY = 40_000;

function tidy(text) {
  return String(text == null ? "" : text).replace(/\r\n?/g, "\n");
}

function clip(value, size) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, size);
}

// A note needs a title it can be found by. The first line is the title when he
// did not give one, which is how a person writes a note anyway.
function titleOf(title, text) {
  const given = clip(title, MAX_TITLE);
  if (given) return given;
  const first = tidy(text)
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);
  if (!first) return "Untitled note";
  return clip(first, 72) + (first.length > 72 ? "…" : "");
}

function bodyOf(text) {
  return tidy(text).trim().slice(0, MAX_BODY);
}

function wordCount(text) {
  return (String(text || "").match(/[\p{L}\p{N}]+/gu) || []).length;
}

function preview(text, size = 110) {
  const clean = tidy(text).replace(/\s+/g, " ").trim();
  return clean.length > size ? clean.slice(0, size).trimEnd() + "…" : clean;
}

// One saved entry, as the screen and Shadow both see it.
function entry(record = {}) {
  const text = bodyOf(record.text || "");
  return {
    at: Number(record.at) || 0,
    title: titleOf(record.title, text),
    text,
    tags: Array.isArray(record.tags) ? record.tags.slice(0, 8).map((tag) => clip(tag, 24)) : [],
    source: clip(record.source, 200),
    words: wordCount(text),
    preview: preview(text),
    day: record.at ? localtime.dayOf(record.at) : "",
  };
}

function newest(records = []) {
  return records
    .filter((record) => record && record.at)
    .map(entry)
    .sort((a, b) => b.at - a.at);
}

// A search over his own notes: every word has to land somewhere, and a word in
// the title counts for more than one in the body.
function search(records = [], query = "") {
  const notes = newest(records);
  const wanted = clip(query, 200).toLowerCase();
  if (!wanted) return notes;
  const words = wanted.split(/\s+/).filter(Boolean);
  const scored = [];
  for (const note of notes) {
    const title = note.title.toLowerCase();
    const text = note.text.toLowerCase();
    let score = 0;
    let missed = false;
    for (const word of words) {
      if (title.includes(word)) score += 3;
      else if (text.includes(word)) score += 1;
      else missed = true;
    }
    if (missed) continue;
    scored.push({ note, score });
  }
  scored.sort((a, b) => b.score - a.score || b.note.at - a.note.at);
  return scored.map((item) => item.note);
}

// What a note is called when it is written into a file, or offered to cards.
function fileName(note) {
  const stem = clip(note.title, 60)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
  return (stem || "note") + ".txt";
}

module.exports = {
  entry,
  newest,
  search,
  titleOf,
  bodyOf,
  preview,
  wordCount,
  fileName,
  MAX_TITLE,
  MAX_BODY,
};
