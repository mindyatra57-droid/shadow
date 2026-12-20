const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { Index, tokens, stem } = require("../app/vector");

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "shadow-vector-"));

test("the right line comes back first, by meaning family not exact letters", () => {
  const index = new Index();
  index.add("memory", "1", "He asked me to rent a flat in Jaipur and I found two listings.");
  index.add("memory", "2", "He asked for a logo for his web studio, blue and sharp.");
  index.add("note", "3", "Chemistry: the periodic table, groups and periods.");
  const [first] = index.search("renting a flat");
  assert.equal(first.id, "1");
  assert.ok(first.score > 0.1);
  const [second] = index.search("studio logo");
  assert.equal(second.id, "2");
  assert.deepEqual(index.search("quantum entanglement"), []);
});

test("a collection can be searched on its own", () => {
  const index = new Index();
  index.add("note", "a", "rent and lease rules");
  index.add("memory", "b", "rent paid for the shop");
  const notes = index.search("rent", { collection: "note" });
  assert.equal(notes.length, 1);
  assert.equal(notes[0].collection, "note");
});

test("adding the same thing twice replaces it instead of doubling it", () => {
  const index = new Index();
  index.add("note", "x", "photosynthesis in plants");
  index.add("note", "x", "photosynthesis in green plants");
  assert.equal(index.size, 1);
  assert.match(index.docs[0].text, /green/);
});

test("a removed entry stops answering", () => {
  const index = new Index();
  index.add("note", "gone", "the lease agreement draft");
  assert.equal(index.search("lease").length, 1);
  assert.equal(index.remove("note", "gone"), true);
  assert.equal(index.search("lease").length, 0);
  assert.equal(index.remove("note", "gone"), false);
});

test("it survives a restart and still answers the same way", () => {
  const file = path.join(temp(), "index.json");
  const index = new Index({ file });
  index.add("memory", "1", "booked a train to Delhi on Tuesday");
  index.add("memory", "2", "made a poster for the fest");
  index.save();
  const again = new Index({ file });
  assert.equal(again.load(), 2);
  const [hit] = again.search("train delhi");
  assert.equal(hit.id, "1");
});

test("a broken index file is an empty index, not a crash", () => {
  const file = path.join(temp(), "index.json");
  fs.writeFileSync(file, "{not json");
  const index = new Index({ file });
  assert.equal(index.load(), 0);
  assert.deepEqual(index.search("anything"), []);
});

test("a rebuild starts from nothing, so nothing stale survives", () => {
  const index = new Index();
  index.add("memory", "old", "an old thing about rent");
  index.rebuild([{ collection: "note", id: "n1", text: "a new note about exams" }]);
  assert.equal(index.size, 1);
  assert.equal(index.search("rent").length, 0);
  assert.equal(index.search("exams")[0].id, "n1");
});

test("common words carry no weight and are dropped", () => {
  assert.deepEqual(tokens("the a an of to"), []);
  assert.deepEqual(tokens("Rent-ing flats"), ["rent", "flat"]);
  assert.equal(stem("leases"), "leas");
});

test("a very long entry is clipped, not refused", () => {
  const index = new Index();
  index.add("note", "long", "lease ".repeat(4000));
  assert.equal(index.size, 1);
  assert.ok(index.docs[0].text.length <= 4000);
});
