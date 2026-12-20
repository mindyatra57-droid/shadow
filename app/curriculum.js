// A syllabus or a chapter list, read as topics he can be asked about. It is
// plain text in, structure out: headings, numbered lines, bullet lines, and
// "Unit 3: ..." style labels all become topics with their own items.
//
// Nothing here invents content. What the page says is what the plan and the
// quiz use.

const UNIT = /^(?:unit|chapter|module|lesson|topic|week|part)\s*[-–:#.]?\s*(\d+|[ivxlc]+)\b[:.\-–]?\s*(.*)$/i;
const NUMBERED = /^\s*(\d{1,2})[.)]\s+(.*)$/;
const BULLET = /^\s*[-*•·]\s+(.*)$/;
const HEADING = /^\s*(?:#{1,4}\s+(.*)|([A-Z][A-Z0-9 ,&/'()\-]{3,60}))\s*$/;

function tidy(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .replace(/^[\s:.\-–]+|[\s:.\-–]+$/g, "")
    .trim();
}

// The lines of a document, without page furniture.
function lines(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+$/, ""))
    .filter((line) => line.trim() && !/^\s*page\s+\d+/i.test(line));
}

function parse(text, { title = "" } = {}) {
  const rows = lines(text);
  const topics = [];
  let current = null;
  let heading = "";
  for (const row of rows) {
    const unit = UNIT.exec(row.trim());
    const numbered = NUMBERED.exec(row);
    const bullet = BULLET.exec(row);
    const head = !numbered && !bullet && !unit ? HEADING.exec(row.trim()) : null;
    if (unit) {
      current = {
        name: tidy(unit[2]) || "Unit " + unit[1],
        label: "Unit " + unit[1],
        items: [],
      };
      topics.push(current);
      continue;
    }
    if (head && head[1]) {
      heading = tidy(head[1]);
      continue;
    }
    if (head && head[2] && !topics.length) {
      heading = tidy(head[2]);
      continue;
    }
    const item = numbered
      ? tidy(numbered[2])
      : bullet
        ? tidy(bullet[1])
        : null;
    if (item) {
      if (!current) {
        current = { name: heading || "Topics", label: "", items: [] };
        topics.push(current);
      }
      if (item.length > 1) current.items.push(item);
      continue;
    }
    const plain = tidy(row);
    // The first line of a syllabus is what it is called, not a topic in it.
    if (!topics.length && !heading && !current && plain) {
      heading = plain;
      continue;
    }
    // A plain line under a topic is one more thing in it.
    if (plain.length > 2 && plain.length < 200) {
      if (!current) {
        current = { name: heading || "Topics", label: "", items: [] };
        topics.push(current);
      }
      current.items.push(plain);
    }
  }
  const kept = topics
    .map((topic) => ({ ...topic, items: unique(topic.items) }))
    .filter((topic) => topic.items.length || topic.name);
  return {
    title: tidy(title) || heading || "Syllabus",
    topics: kept,
    items: kept.reduce((total, topic) => total + topic.items.length, 0),
  };
}

function unique(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

// A plan across the days he has, one topic at a time, biggest first so the long
// units are not left to the last night.
function plan(curriculum, { days = 7 } = {}) {
  const topics = [...(curriculum?.topics || [])];
  const total = Math.max(1, Number(days) || 7);
  if (!topics.length) return { days: [], empty: true };
  const weight = (topic) => Math.max(1, topic.items.length);
  const sum = topics.reduce((all, topic) => all + weight(topic), 0);
  const sessions = Array.from({ length: total }, (_, index) => ({
    day: index + 1,
    topics: [],
    items: [],
  }));
  let cursor = 0;
  for (const topic of topics) {
    const share = Math.max(1, Math.round((weight(topic) / sum) * total));
    for (let i = 0; i < share && cursor < total; i++) {
      sessions[cursor].topics.push(topic.name);
      sessions[cursor].items.push(...topic.items);
      cursor++;
    }
    if (cursor >= total) cursor = total - 1;
  }
  return {
    days: sessions
      .map((session) => ({
        day: session.day,
        topics: unique(session.topics),
        items: unique(session.items),
      }))
      .filter((session) => session.topics.length),
    empty: false,
  };
}

// Questions from the material itself: a topic is asked about, and one of its
// own lines is the answer. Cloze on the key words keeps it honest: nothing is
// made up, and the answer is on the page.
function quiz(curriculum, { count = 10 } = {}) {
  const cards = [];
  for (const topic of curriculum?.topics || []) {
    for (const item of topic.items) {
      const card = cloze(item, topic.name);
      if (card) cards.push(card);
      if (cards.length >= count) return cards;
    }
  }
  return cards;
}

function cloze(item, topic) {
  const words = String(item).split(/\s+/);
  if (words.length < 4) return null;
  // The longest word is the one worth asking about.
  let index = -1;
  let best = 3;
  words.forEach((word, position) => {
    const clean = word.replace(/[^\p{L}\p{N}]/gu, "");
    if (clean.length > best) {
      best = clean.length;
      index = position;
    }
  });
  if (index < 0) return null;
  // Punctuation at the edges goes; an apostrophe or a hyphen inside stays.
  const answer = words[index].replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  const blanked = words
    .map((word, position) => (position === index ? "____" : word))
    .join(" ");
  return {
    topic,
    front: blanked,
    back: answer,
    source: item,
  };
}

module.exports = { parse, plan, quiz, cloze, unique };
