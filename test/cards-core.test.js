const test = require("node:test");
const assert = require("node:assert/strict");

const cards = require("../app/cards-core");

test("question and answer lines become cards", () => {
  const made = cards.parse("Q: What is force?\nA: Mass times acceleration.\nQ: What is work?\nA: Force times distance.");
  assert.equal(made.length, 2);
  assert.equal(made[0].front, "What is force?");
  assert.equal(made[0].back, "Mass times acceleration.");
});

test("a definition line becomes a card, and a sentence with a colon does not", () => {
  const made = cards.parse(
    "Mitochondria - the powerhouse of the cell\nOsmosis: water moving through a membrane\nHe said: this is not a card because the left side is a sentence.",
  );
  assert.equal(made.length, 2);
  assert.deepEqual(made.map((card) => card.front), ["Mitochondria", "Osmosis"]);
});

test("the same question twice is one card, and a card needs both sides", () => {
  const made = cards.parse("Q: What is pH?\nA: A measure of acidity.\nQ: What is pH?\nA: A measure of acidity.\nQ: No answer here");
  assert.equal(made.length, 1);
  assert.deepEqual(cards.parse(""), []);
});

test("decks are named by where the cards came from", () => {
  const list = cards.list([
    { at: 3, front: "a", back: "b", source: "Physics page 4" },
    { at: 2, front: "c", back: "d", source: "Physics page 4" },
    { at: 1, front: "e", back: "f", topic: "Chemistry" },
    { at: 0, front: "no back" },
  ]);
  assert.equal(list.length, 3);
  assert.deepEqual(cards.decks(list), [
    { name: "Physics page 4", cards: 2 },
    { name: "Chemistry", cards: 1 },
  ]);
  assert.equal(cards.deckName("", "Cards"), "Cards");
});

test("a card he got wrong comes back before one he knew", () => {
  const list = cards.list([
    { at: 1, front: "known", back: "x" },
    { at: 2, front: "wrong", back: "y" },
    { at: 3, front: "new", back: "z" },
  ]);
  const history = { 1: { seen: 3, right: 3 }, 2: { seen: 2, right: 0 } };
  assert.deepEqual(cards.order(list, history).map((card) => card.front), ["wrong", "new", "known"]);
});

test("a study session asks, reveals, grades and ends", () => {
  const list = cards.list([
    { at: 1, front: "one", back: "1" },
    { at: 2, front: "two", back: "2" },
  ]);
  const session = cards.session(list, { at: 100 });
  assert.equal(cards.progress(session).total, 2);
  // The list is newest first, so the card written last is asked first.
  assert.equal(cards.current(session).front, "two");
  // Grading before the answer is shown is refused, not counted.
  assert.equal(cards.grade(session, true).ok, false);
  assert.equal(cards.reveal(session), true);
  const first = cards.grade(session, false);
  assert.equal(first.ok, true);
  assert.equal(first.done, false);
  // The card he got wrong is asked again in the same session.
  assert.equal(session.queue.length, 3);
  assert.equal(cards.current(session).front, "one");
  cards.reveal(session);
  cards.grade(session, true);
  assert.equal(cards.current(session).front, "two");
  cards.reveal(session);
  const last = cards.grade(session, true);
  assert.equal(last.done, true);
  assert.deepEqual(cards.progress(session), { asked: 3, right: 2, wrong: 1, at: 3, total: 3, done: true });
  assert.equal(cards.current(session), null);
});

test("what he answered is remembered per card", () => {
  let history = {};
  history = cards.remember(history, 7, true, 1000);
  history = cards.remember(history, 7, false, 2000);
  assert.deepEqual(history["7"], { seen: 2, right: 1, last: 2000 });
  // A card with no history reads as unseen, not as broken.
  assert.equal(cards.order(cards.list([{ at: 9, front: "a", back: "b" }]), {})[0].front, "a");
});

test("an answer of one character still makes a card", () => {
  const cards = require("../app/cards-core").parse("Q: What is 2+2?\nA: 4\nQ: Capital of France?\nA: Paris");
  assert.equal(cards.length, 2);
  assert.equal(cards[0].back, "4");
});
