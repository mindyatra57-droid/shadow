// The flashcards screen's head, with no window in it.
//
// Cards come from material he already has: a note, a page of a PDF, a chapter.
// This turns that material into question and answer pairs, keeps them in decks
// by where they came from, and runs the study order: a card he got wrong comes
// back before one he knew.
const MAX_FRONT = 300;
const MAX_BACK = 600;
const MAX_CARDS = 60;

function tidy(text) {
  return String(text == null ? "" : text).replace(/\s+/g, " ").trim();
}

function clip(value, size) {
  return tidy(value).slice(0, size);
}

// Question and answer lines, then "term - meaning" and "term: meaning". The
// first form is what a person writes; the others are how a book sets a
// definition out.
function parse(text, { limit = MAX_CARDS } = {}) {
  const source = String(text == null ? "" : text).replace(/\r\n?/g, "\n");
  // A PDF gives one long run of words with no line breaks, so a long line is
  // read as sentences before anything is looked for in it.
  const segments = source.split("\n").flatMap((line) => {
    const trimmed = line.trim();
    if (!trimmed) return [];
    if (trimmed.length <= 220) return [trimmed];
    return (trimmed.match(/[^.!?]+[.!?]*\s*/g) || [trimmed]).map((one) => one.trim());
  });
  const cards = [];
  const push = (front, back) => {
    const question = clip(front, MAX_FRONT);
    const answer = clip(back, MAX_BACK);
    if (!question || !answer) return;
    if (question.length < 3 || answer.length < 2) return;
    if (cards.some((card) => card.front.toLowerCase() === question.toLowerCase())) return;
    cards.push({ front: question, back: answer });
  };

  let question = "";
  for (const line of segments) {
    const asked = /^(?:Q|Question)\s*[:.\-–]\s*(.+)$/i.exec(line);
    const answered = /^(?:A|Answer)\s*[:.\-–]\s*(.+)$/i.exec(line);
    if (asked) {
      question = asked[1];
      continue;
    }
    if (answered && question) {
      push(question, answered[1]);
      question = "";
    }
  }

  // "Term — meaning", "Term: meaning" and "Term - meaning", one per line. A
  // colon inside a sentence ("he said: this") is not a card, so the left side
  // must be short and must not be a finished sentence. A run of words with no
  // line breaks can hold more than one definition, so every dash is looked at.
  for (const line of segments) {
    if (/^(?:Q|Question|A|Answer)\s*[:.\-–]/i.test(line)) continue;
    const pairs = [...line.matchAll(/([^.!?]{3,60}?)\s+[-–—]\s+([^.!?]{3,200})/g)];
    const colon = /^(?:[-*•]\s*)?([^:—–\t]{3,60}?)\s*(?::|—|–|\t)\s*(.{3,400})$/.exec(line);
    if (colon) pairs.unshift(colon);
    for (const pair of pairs) {
      const left = String(pair[1] || "").trim();
      const right = String(pair[2] || "").trim();
      if (!left || !right) continue;
      if (/[.!?]$/.test(left)) continue;
      // A colon or dash after a clause is a sentence carrying on, not a term.
      if (/^(?:he|she|it|they|we|i|you|this|that|these|those|there|here)\b/i.test(left)) continue;
      if (left.split(/\s+/).length > 6) continue;
      if (left.includes(",")) continue;
      push(left, right);
      if (cards.length >= limit) break;
    }
    if (cards.length >= limit) break;
  }
  return cards.slice(0, limit);
}

// A deck is where the cards came from: one note, one page, one chapter.
function deckName(source, fallback = "Cards") {
  const name = clip(source, 80);
  return name || fallback;
}

function decks(cards = []) {
  const byName = new Map();
  for (const card of cards) {
    const name = deckName(card.deck || card.source, "Cards");
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(card);
  }
  return [...byName.entries()]
    .map(([name, list]) => ({ name, cards: list.length }))
    .sort((a, b) => b.cards - a.cards || a.name.localeCompare(b.name));
}

// A card as the screen keeps it: the two sides, where it came from, and how it
// has gone so far.
function card(record = {}) {
  return {
    at: Number(record.at) || 0,
    front: clip(record.front, MAX_FRONT),
    back: clip(record.back, MAX_BACK),
    deck: deckName(record.deck || record.source || record.topic, "Cards"),
    source: clip(record.source || "", 200),
  };
}

// Newest first, and only cards that have both sides.
function list(records = []) {
  return records
    .filter((record) => record && record.front && record.back)
    .map(card)
    .sort((a, b) => b.at - a.at);
}

// The study order: what he got wrong comes back, then what he has not seen,
// then what he knew. A card's history is {seen, right, last} by card id.
function order(cards = [], history = {}) {
  const scored = cards.map((item, index) => {
    const past = history[item.at] || history[String(item.at)] || {};
    const seen = Number(past.seen) || 0;
    const right = Number(past.right) || 0;
    const wrong = Math.max(0, seen - right);
    return { item, index, weight: wrong * 3 + (seen ? Math.max(0, 2 - right) : 1) };
  });
  scored.sort((a, b) => b.weight - a.weight || a.index - b.index);
  return scored.map((entry) => entry.item);
}

// One study session, as a plain object so a test can run it without a screen.
function session(cards = [], { history = {}, at = 0 } = {}) {
  const queue = order(cards, history);
  return {
    started: at,
    queue,
    index: 0,
    asked: 0,
    right: 0,
    wrong: 0,
    revealed: false,
  };
}

function current(state) {
  if (!state || !state.queue || state.index >= state.queue.length) return null;
  return state.queue[state.index];
}

function reveal(state) {
  if (!state || !current(state)) return false;
  state.revealed = true;
  return true;
}

// "again" puts the card back a few places on, so it is asked once more in the
// same session; "got it" moves on.
function grade(state, right, { back = 3 } = {}) {
  const card = current(state);
  if (!card || !state.revealed) return { ok: false, reason: "Show the answer first." };
  state.asked += 1;
  if (right) state.right += 1;
  else state.wrong += 1;
  state.revealed = false;
  if (!right) {
    const at = Math.min(state.queue.length, state.index + 1 + back);
    state.queue.splice(at, 0, card);
  }
  state.index += 1;
  return { ok: true, right: Boolean(right), done: state.index >= state.queue.length };
}

function progress(state) {
  const total = state ? state.queue.length : 0;
  return {
    asked: state ? state.asked : 0,
    right: state ? state.right : 0,
    wrong: state ? state.wrong : 0,
    at: state ? state.index : 0,
    total,
    done: Boolean(state) && state.index >= total,
  };
}

// What one card's history becomes after an answer.
function remember(history = {}, id, right, at = Date.now()) {
  const key = String(id);
  const past = history[key] || { seen: 0, right: 0 };
  return {
    ...history,
    [key]: {
      seen: (Number(past.seen) || 0) + 1,
      right: (Number(past.right) || 0) + (right ? 1 : 0),
      last: at,
    },
  };
}

const api = {
  parse,
  decks,
  deckName,
  card,
  list,
  order,
  session,
  current,
  reveal,
  grade,
  progress,
  remember,
  MAX_FRONT,
  MAX_BACK,
};

// The page loads this file too, so the same functions answer for a hand and
// for Shadow. Nothing here touches a file or a screen.
if (typeof module !== "undefined") module.exports = api;
if (typeof window !== "undefined") window.CardCore = api;
