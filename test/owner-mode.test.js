const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");

const intents = require("../app/local-intents");
const owner = require("../app/owner");
const { instructions, withOwner } = require("../app/realtime");
const { Links, rewrite, DEFAULTS } = require("../app/links");
const { validate } = require("../app/commands");

const PORTFOLIO = "https://dhairy-portfolio.vercel.app/";
const INSTAGRAM = "https://www.instagram.com/webdeveloper1108";

function store() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "shadow-owner-")), "links.json");
  return new Links({ file });
}

test("the owner gate opens on the words he actually says, and closes when he says so", () => {
  const opens = [
    "owner password",
    "main tera owner hoon",
    "main tera owner hoon, mujhe owner mode pe bhejna hai",
    "mujhe owner mode pe bhejna hai",
    "owner mode on karo",
    "i am the owner",
  ];
  for (const said of opens) {
    const hit = intents.resolve(said);
    assert.equal(hit?.kind, "owner", said);
    assert.equal(hit.op, "on", said);
  }
  for (const said of ["owner mode band karo", "owner mode off"]) {
    const hit = intents.resolve(said);
    assert.equal(hit?.kind, "owner", said);
    assert.equal(hit.op, "off", said);
  }
  assert.equal(intents.resolve("kal ki meeting yaad hai?"), null);
});

test("Hindi is the default he asks for, and English only when he asks for it", () => {
  assert.equal(intents.resolve("Hindi mein bolna")?.code, "hi-Latn");
  assert.equal(intents.resolve("hinglish mein baat karo")?.code, "hi-Latn");
  assert.equal(intents.resolve("bolo english mein")?.code, "en");
  // A film, not a language.
  assert.equal(intents.resolve("Hindi film chalao"), null);
});

test("who made him, and how to reach him: two pages and no invented contact", () => {
  const hit = intents.resolve(
    "Dhairy Vairagi jisne tujhe banaya hai, usse contact karne ka koi tareeka hai?",
  );
  assert.equal(hit?.kind, "maker");
  assert.match(hit.reply, /Dhairy Vairagi/);
  assert.ok(hit.reply.includes(PORTFOLIO));
  assert.ok(hit.reply.includes(INSTAGRAM));
  assert.match(hit.reply, /phone number ya email nahi hai/);
});

test("owner mode switches the persona, and the persona cannot deny owner mode exists", () => {
  owner.leave();
  assert.equal(withOwner(instructions), instructions);
  owner.enter();
  const text = withOwner(instructions);
  assert.match(text, /Owner mode is on/);
  assert.match(text, /Never say you have no owner mode, no admin panel/);
  assert.match(text, /no safety rule is loosened/);
  assert.match(text, /real bug/);
  owner.leave();
});

test("the prompt carries the real links and forbids building a web address from his name", () => {
  assert.match(instructions, /dhairy-portfolio\.vercel\.app/);
  assert.match(instructions, /instagram\.com\/webdeveloper1108/);
  assert.match(instructions, /Never build a web address out of his name/);
  // The voice path reads the same text, so the owner paragraph reaches it too.
  const wire = fs.readFileSync(path.join(__dirname, "..", "app", "gemini-wire.js"), "utf8");
  assert.match(wire, /withOwner\(instructions\)/);
});

test("his two pages open at the stored address, never searched and never composed", () => {
  const links = store();
  assert.equal(DEFAULTS.find((one) => one.id === "portfolio").url, PORTFOLIO);
  assert.equal(DEFAULTS.find((one) => one.id === "instagram").url, INSTAGRAM);
  const cases = [
    [{ action: "open", text: "portfolio" }, PORTFOLIO],
    [{ action: "open", text: "mera portfolio khol de" }, PORTFOLIO],
    [{ action: "open", text: "Dhairy ka portfolio" }, PORTFOLIO],
    [{ action: "web", op: "search", text: "dhairy vairagi portfolio" }, PORTFOLIO],
    [{ action: "open", text: "dhairyvairagi.portfolio.com" }, PORTFOLIO],
    [{ action: "open", text: "mera instagram khol" }, INSTAGRAM],
    [{ action: "web", op: "open", text: "dhairyvairagi.instagram.com" }, INSTAGRAM],
  ];
  for (const [step, url] of cases) {
    const [out] = rewrite(links, [step]);
    assert.equal(out.action, "open", JSON.stringify(step));
    assert.equal(out.url, url, JSON.stringify(step));
    // Whatever it is now, it is still a step the app accepts.
    assert.doesNotThrow(() => validate([{ ...out }]), JSON.stringify(out));
  }
  // Something that is not his is left alone.
  const [other] = rewrite(links, [{ action: "web", op: "search", text: "weather in jaipur" }]);
  assert.equal(other.action, "web");
});

test("owner mode and the language are steps the model can actually send", () => {
  const { tool } = require("../app/commands");
  const actions = tool.parameters.properties.steps.items.properties.action.enum;
  assert.ok(actions.includes("owner"));
  assert.ok(actions.includes("language"));
  assert.doesNotThrow(() => validate([{ action: "owner", op: "on", effect: "none" }]));
  assert.doesNotThrow(() => validate([{ action: "owner", op: "off", effect: "none" }]));
  assert.doesNotThrow(() => validate([{ action: "language", text: "hi-Latn", effect: "none" }]));
  assert.doesNotThrow(() => validate([{ action: "language", text: "en", effect: "none" }]));
  assert.throws(() => validate([{ action: "language", text: "klingon", effect: "none" }]));
});
