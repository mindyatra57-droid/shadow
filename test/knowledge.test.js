const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const knowledge = require("../app/knowledge");
const { Memory } = require("../app/memory");
const { Index } = require("../app/vector");
const { Tokens } = require("../app/tokens");

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "shadow-know-"));

function context(extra = {}) {
  const root = temp();
  return {
    root,
    memory: new Memory({ root: path.join(root, "memory") }),
    index: new Index({ file: path.join(root, "index.json") }),
    folder: root,
    ...extra,
  };
}

function pdfFile(text) {
  const body = Buffer.from("BT /F1 12 Tf 72 720 Td (" + text + ") Tj ET", "latin1");
  const head = Buffer.from("%PDF-1.4\n4 0 obj << /Length " + body.length + " >>\nstream\n", "latin1");
  const tail = Buffer.from("\nendstream\nendobj\ntrailer << /Root 1 0 R >>\n%%EOF\n", "latin1");
  const file = path.join(temp(), "chapter.pdf");
  fs.writeFileSync(file, Buffer.concat([head, body, tail]));
  return file;
}

test("a folder is listed and a file is written, read and deleted by name", async () => {
  const ctx = context();
  const made = await knowledge.run(
    { action: "file", op: "write", text: path.join(ctx.root, "todo.txt"), body: "buy ink" },
    ctx,
  );
  assert.match(made.result, /Wrote/);
  const listed = await knowledge.run({ action: "file", op: "list", text: ctx.root }, ctx);
  assert.match(listed.result, /todo\.txt/);
  const read = await knowledge.run(
    { action: "file", op: "read", text: path.join(ctx.root, "todo.txt") },
    ctx,
  );
  assert.match(read.result, /buy ink/);
  // What it read is remembered, so it can be asked about later.
  assert.equal(ctx.memory.list("source").length, 1);
  const deleted = await knowledge.run(
    { action: "file", op: "delete", text: path.join(ctx.root, "todo.txt") },
    ctx,
  );
  assert.match(deleted.result, /Deleted/);
  assert.equal(fs.existsSync(path.join(ctx.root, "todo.txt")), false);
});

test("copy, move, rename and a new folder", async () => {
  const ctx = context();
  const source = path.join(ctx.root, "a.txt");
  fs.writeFileSync(source, "x");
  await knowledge.run({ action: "file", op: "folder", text: path.join(ctx.root, "box") }, ctx);
  const copied = await knowledge.run(
    { action: "file", op: "copy", text: source, to: path.join(ctx.root, "box") },
    ctx,
  );
  assert.match(copied.result, /Copied/);
  const moved = await knowledge.run(
    { action: "file", op: "move", text: path.join(ctx.root, "box", "a.txt"), to: path.join(ctx.root, "b.txt") },
    ctx,
  );
  assert.match(moved.result, /Moved/);
  const renamed = await knowledge.run(
    { action: "file", op: "rename", text: path.join(ctx.root, "b.txt"), name: "c.txt" },
    ctx,
  );
  assert.match(renamed.result, /Renamed/);
  assert.ok(fs.existsSync(path.join(ctx.root, "c.txt")));
});

test("a file action with no path says what it needs", async () => {
  const ctx = context();
  await assert.rejects(
    () => knowledge.run({ action: "file", op: "read", text: "" }, ctx),
    /Which file/,
  );
  await assert.rejects(
    () => knowledge.run({ action: "file", op: "write", text: path.join(ctx.root, "x.txt") }, ctx),
    /what to put in/,
  );
  await assert.rejects(
    () => knowledge.run({ action: "file", op: "write", body: "text" }, ctx),
    /Which file/,
  );
});

test("a PDF is read and remembered", async () => {
  const ctx = context();
  const file = pdfFile("The lease must be registered with the sub registrar");
  const out = await knowledge.run({ action: "pdf", text: file }, ctx);
  assert.match(out.result, /registered/);
  assert.equal(ctx.memory.list("source").length, 1);
});

test("a note is added, listed, found and deleted", async () => {
  const ctx = context();
  await knowledge.run(
    { action: "note", op: "add", text: "Pay the electricity bill before the tenth", name: "Bills" },
    ctx,
  );
  const listed = await knowledge.run({ action: "note" }, ctx);
  assert.match(listed.result, /Bills/);
  const found = await knowledge.run({ action: "note", op: "find", text: "electricity" }, ctx);
  assert.match(found.result, /Bills/);
  const gone = await knowledge.run({ action: "note", op: "delete", text: "electricity" }, ctx);
  assert.match(gone.result, /Deleted/);
  assert.equal(ctx.memory.list("note").length, 0);
});

test("a note that is not there is said plainly", async () => {
  const ctx = context();
  const out = await knowledge.run({ action: "note", op: "find", text: "quantum" }, ctx);
  assert.match(out.result, /no note/);
  const none = await knowledge.run({ action: "note" }, ctx);
  assert.match(none.result, /no notes yet/);
});

test("cards are made from the material when no model is there", async () => {
  const ctx = context();
  const text =
    "Unit 1: Electrostatics\n1. Coulomb's law gives the force between two charges\n2. Electric field is force per unit charge";
  const out = await knowledge.run(
    { action: "cards", text, count: 4, name: "Physics" },
    ctx,
  );
  assert.match(out.result, /cards made/);
  assert.ok(out.cards.length >= 1);
  assert.equal(ctx.memory.list("card").length, out.cards.length);
  const review = await knowledge.run({ action: "cards", op: "review" }, ctx);
  assert.match(review.result, /____/);
});

test("cards come from the model when it answers in the asked shape", async () => {
  const ctx = context({
    ask: async () => "Q: What is Ohm's law?\nA: V equals I times R\nQ: Unit of resistance?\nA: Ohm",
  });
  const out = await knowledge.run({ action: "cards", text: "electricity notes", count: 2 }, ctx);
  assert.equal(out.cards.length, 2);
  assert.equal(out.cards[0].back, "V equals I times R");
});

test("a syllabus becomes topics, a plan and a quiz", async () => {
  const ctx = context();
  const text = [
    "Physics — Class 12",
    "Unit 1: Electrostatics",
    "1. Coulomb's law gives the force between charges",
    "Unit 2: Current Electricity",
    "1. Ohm's law relates voltage and current",
  ].join("\n");
  const parsed = await knowledge.run({ action: "study", text }, ctx);
  assert.match(parsed.result, /2 topics/);
  const planned = await knowledge.run({ action: "study", op: "plan", text, days: 4 }, ctx);
  assert.match(planned.result, /Day 1/);
  const quiz = await knowledge.run({ action: "study", op: "quiz", text, count: 3 }, ctx);
  assert.match(quiz.result, /questions from/);
  assert.ok(ctx.memory.list("topic").length >= 1);
});

test("a syllabus with nothing in it is refused with a sentence", async () => {
  const ctx = context();
  await assert.rejects(() => knowledge.run({ action: "study", text: "" }, ctx), /Give me the syllabus/);
});

test("a stored sign-in is listed by name and forgotten, never printed", async () => {
  const key = Buffer.from("k".repeat(32));
  const cipher = {
    seal: (text) =>
      Buffer.from(text, "utf8").map((b, i) => b ^ key[i % key.length]).toString("base64"),
    open: (sealed) =>
      Buffer.from(Buffer.from(sealed, "base64").map((b, i) => b ^ key[i % key.length])).toString("utf8"),
  };
  const tokens = new Tokens({ file: path.join(temp(), "tokens.json"), cipher, clock: () => 1 });
  tokens.set("college portal", "SECRET-TOKEN");
  const ctx = context({ tokens });
  const listed = await knowledge.run({ action: "token" }, ctx);
  assert.match(listed.result, /college portal/);
  assert.equal(listed.result.includes("SECRET-TOKEN"), false);
  const removed = await knowledge.run({ action: "token", op: "remove", text: "college portal" }, ctx);
  assert.match(removed.result, /Forgot/);
});

test("an unknown action is refused instead of guessed at", async () => {
  await assert.rejects(() => knowledge.run({ action: "teleport" }, context()), /do not know/);
});

test("research reads pages and writes one file with where they came from", async () => {
  const web = require("../app/web");
  const ctx = context();
  const original = { search: web.search, page: web.page };
  web.search = async () => ({
    query: "lease rules",
    count: 1,
    results: [{ title: "A page", url: "https://a.example/x", snippet: "s" }],
  });
  web.page = async () => ({
    url: "https://a.example/x",
    title: "A page",
    chars: 30,
    truncated: false,
    text: "The lease must be registered with the registrar.",
  });
  try {
    const out = await knowledge.run({ action: "web", op: "research", text: "lease rules" }, ctx);
    assert.match(out.result, /Wrote/);
    const body = fs.readFileSync(out.path, "utf8");
    assert.match(body, /registered with the registrar/);
    assert.match(body, /https:\/\/a\.example\/x/);
    assert.equal(ctx.memory.list("source").length, 1);
  } finally {
    Object.assign(web, original);
  }
});
