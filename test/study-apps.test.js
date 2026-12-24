const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const apps = require("../app/study-apps");
const commands = require("../app/commands");

const needsText = new Set(["open", "read", "find", "press", "new", "edit", "delete", "make"]);

test("the three apps are actions the command layer knows and can describe", () => {
  const enumValues = commands.tool.parameters.properties.steps.items.properties.action.enum;
  assert.deepEqual([...apps.ACTIONS].sort(), ["flashcards", "notepad", "reader"]);
  for (const action of apps.ACTIONS) assert.ok(enumValues.includes(action), action);
  const covered = commands
    .capabilities()
    .can.join(" ")
    .includes("read a PDF page by page");
  assert.ok(covered, "the ability list says what these apps do");
});

test("the command layer accepts exactly the operations each app handles", () => {
  for (const [action, ops] of Object.entries(apps.OPS)) {
    for (const op of ops) {
      const step = { action, op, effect: "none" };
      if (needsText.has(op)) step.text = "something";
      assert.doesNotThrow(() => commands.validate([step]), action + ":" + op);
    }
    assert.throws(() => commands.validate([{ action, op: "nonsense", text: "x", effect: "none" }]));
  }
  // A PDF has to be named, and a control pressed by name.
  assert.throws(() => commands.validate([{ action: "reader", op: "open", effect: "none" }]));
  assert.throws(() => commands.validate([{ action: "reader", op: "press", effect: "none" }]));
  assert.throws(() => commands.validate([{ action: "notepad", op: "new", effect: "none" }]));
});

test("deleting a note or a card is marked as a delete", () => {
  const [step] = commands.validate([
    { action: "notepad", op: "delete", text: "Fees", effect: "none" },
  ]);
  assert.equal(step.effect, "delete");
});

test("every screen names every control it shows, and Shadow can drive it", () => {
  const screens = [
    ["reader.html", "reader.js", "READER"],
    ["notes.html", "notes-page.js", "NOTES"],
    ["cards.html", "cards-page.js", "CARDS"],
  ];
  for (const [html, script, name] of screens) {
    const markup = fs.readFileSync(path.join(__dirname, "..", "app", html), "utf8");
    const code = fs.readFileSync(path.join(__dirname, "..", "app", script), "utf8");
    const acts = [...markup.matchAll(/data-act="([^"]+)"/g)].map((item) => item[1]);
    assert.ok(acts.length >= 4, html + " shows controls");
    for (const act of acts) {
      const head = act.split(":")[0];
      assert.ok(code.includes('"' + head + '"'), html + " handles " + act);
    }
    assert.match(code, new RegExp("window\\." + name + "\\s*=\\s*\\{"));
    assert.match(code, /controls\(\)\s*\{/);
    assert.match(code, /async apply\(/);
    // The name on screen is Shadow, and his own words are left as they are.
    assert.match(markup, /brand-data\.js/);
    assert.match(markup, /brand-dom\.js/);
    // The window title names the app through brand-dom.js: the page keeps its
    // own word and the name is put in front of it at load. So the markup must
    // not spell the brand at all - a typed name is the copy that survives a
    // rebrand, which is what this asserts against.
    const title = /<title>([^<]*)<\/title>/.exec(markup)?.[1] || "";
    const brand = require("../app/brand-data");
    assert.ok(title.trim(), html + " has a window title");
    assert.ok(
      ![brand.name, ...(brand.legacyNames || [])].some((name) => title.includes(name)),
      html + " window title is the page's own word, the name comes from brand-dom.js: " + title,
    );
  }
});
