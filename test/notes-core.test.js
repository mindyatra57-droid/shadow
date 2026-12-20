const test = require("node:test");
const assert = require("node:assert/strict");

const notes = require("../app/notes-core");

const record = (at, title, text) => ({ at, title, text });

test("a note without a title is named by its first line", () => {
  assert.equal(notes.titleOf("", "Fee is due on Friday.\nPaid by UPI."), "Fee is due on Friday.");
  assert.equal(notes.titleOf("  Physics  ", "anything"), "Physics");
  assert.equal(notes.titleOf("", "   \n  \n"), "Untitled note");
  const long = notes.titleOf("", "x".repeat(200));
  assert.ok(long.length <= 73);
  assert.match(long, /…$/);
});

test("a note keeps his words, line breaks and all", () => {
  const text = "Line one\r\nLine two\n\nLine four";
  assert.equal(notes.bodyOf(text), "Line one\nLine two\n\nLine four");
  assert.equal(notes.wordCount(text), 6);
  assert.equal(notes.preview("a ".repeat(200)).endsWith("…"), true);
});

test("the newest note is first", () => {
  const list = notes.newest([record(1, "Old", "a"), record(3, "New", "b"), record(2, "Mid", "c")]);
  assert.deepEqual(list.map((item) => item.title), ["New", "Mid", "Old"]);
  assert.equal(list[0].day.length, 10);
  assert.deepEqual(notes.newest([]), []);
});

test("a search needs every word, and a title counts for more", () => {
  const list = [
    record(1, "Physics test", "Newton's laws and momentum"),
    record(2, "Shopping", "milk, eggs, physics book"),
    record(3, "Fees", "the fee is due Friday"),
  ];
  assert.deepEqual(notes.search(list, "physics").map((item) => item.at), [1, 2]);
  assert.deepEqual(notes.search(list, "physics momentum").map((item) => item.at), [1]);
  assert.deepEqual(notes.search(list, "fee friday").map((item) => item.at), [3]);
  assert.deepEqual(notes.search(list, "chemistry"), []);
  assert.equal(notes.search(list, "").length, 3);
});

test("a note becomes a file name a person can read", () => {
  assert.equal(notes.fileName({ title: "Physics test 2!" }), "physics-test-2.txt");
  assert.equal(notes.fileName({ title: "  " }), "note.txt");
});
