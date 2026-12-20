const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { Tokens } = require("../app/tokens");
const curriculum = require("../app/curriculum");

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "shadow-tokens-"));

// The same shape the machine's key store gives: seal and open, nothing else.
const cipher = () => {
  const key = Buffer.from("a".repeat(32));
  return {
    seal(text) {
      return Buffer.from(text, "utf8")
        .map((byte, index) => byte ^ key[index % key.length])
        .toString("base64");
    },
    open(sealed) {
      return Buffer.from(
        Buffer.from(sealed, "base64").map((byte, index) => byte ^ key[index % key.length]),
      ).toString("utf8");
    },
  };
};

test("a token is stored sealed, read back, and never listed", () => {
  const file = path.join(temp(), "tokens.json");
  const vault = new Tokens({ file, cipher: cipher(), clock: () => 1 });
  vault.set("College portal", "abc123secret");
  const raw = fs.readFileSync(file, "utf8");
  assert.equal(raw.includes("abc123secret"), false);
  assert.equal(vault.get("college portal"), "abc123secret");
  assert.equal(vault.has("COLLEGE PORTAL"), true);
  const listed = vault.list();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].service, "college portal");
  assert.equal(JSON.stringify(listed).includes("abc123secret"), false);
});

test("without a key store nothing is written at all", () => {
  const file = path.join(temp(), "tokens.json");
  const vault = new Tokens({ file });
  assert.equal(vault.available, false);
  assert.throws(() => vault.set("github", "ghp_x"), /plain file/);
  assert.equal(fs.existsSync(file), false);
});

test("a token sealed with another key reads as nothing, not as garbage", () => {
  const file = path.join(temp(), "tokens.json");
  const first = new Tokens({ file, cipher: cipher() });
  first.set("lms", "tok");
  const other = new Tokens({
    file,
    cipher: {
      seal: (text) => Buffer.from("x" + text).toString("base64"),
      open: () => {
        throw Error("wrong key");
      },
    },
  });
  assert.equal(other.get("lms"), null);
});

test("removing a token stops it being found", () => {
  const file = path.join(temp(), "tokens.json");
  const vault = new Tokens({ file, cipher: cipher() });
  vault.set("obs", "key");
  assert.equal(vault.remove("obs"), true);
  assert.equal(vault.get("obs"), null);
  assert.equal(vault.remove("obs"), false);
});

test("a syllabus becomes topics with their own items", () => {
  const text = [
    "Physics — Class 12",
    "Unit 1: Electrostatics",
    "1. Coulomb's law",
    "2. Electric field",
    "- Gauss theorem",
    "Unit 2: Current Electricity",
    "1. Ohm's law",
    "2. Kirchhoff rules",
  ].join("\n");
  const out = curriculum.parse(text);
  assert.equal(out.topics.length, 2);
  assert.equal(out.topics[0].name, "Electrostatics");
  assert.deepEqual(out.topics[0].items, ["Coulomb's law", "Electric field", "Gauss theorem"]);
  assert.equal(out.items, 5);
});

test("bullets without units still make one topic", () => {
  const out = curriculum.parse("Chapter notes\n- photosynthesis\n- respiration\n- transpiration");
  assert.equal(out.topics.length, 1);
  assert.equal(out.topics[0].items.length, 3);
});

test("a plan spreads the topics across the days he has", () => {
  const out = curriculum.parse(
    "Unit 1: Algebra\n1. sets\n2. relations\n3. functions\nUnit 2: Geometry\n1. triangles\n2. circles",
  );
  const planned = curriculum.plan(out, { days: 3 });
  assert.equal(planned.days.length, 3);
  const names = planned.days.flatMap((day) => day.topics);
  assert.ok(names.includes("Algebra"));
  assert.ok(names.includes("Geometry"));
  assert.equal(planned.days[0].items.length > 0, true);
});

test("a plan for nothing says it is empty instead of inventing days", () => {
  assert.equal(curriculum.plan({ topics: [] }).empty, true);
  assert.deepEqual(curriculum.plan({ topics: [] }).days, []);
});

test("a quiz asks about words that are on the page", () => {
  const out = curriculum.parse(
    "Unit 1: Electrostatics\n1. Coulomb's law gives the force between charges\n2. Electric field is force per charge",
  );
  const cards = curriculum.quiz(out, { count: 5 });
  assert.ok(cards.length >= 1);
  const card = cards[0];
  assert.match(card.front, /____/);
  assert.ok(card.source.includes(card.back));
  assert.equal(card.topic, "Electrostatics");
});

test("a line too short to ask about is skipped", () => {
  assert.equal(curriculum.cloze("Short one", "Unit"), null);
  assert.equal(curriculum.cloze("This line has enough words to ask", "Unit").front.includes("____"), true);
});
