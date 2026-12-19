const test = require("node:test");
const assert = require("node:assert/strict");

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  Plan,
  MAX_STEPS,
  screenNote,
  saveResume,
  loadResume,
  clearResume,
} = require("../app/plan");

test("a plan keeps the person's own lines, without bullets or numbers", () => {
  const plan = Plan.parse(
    ["1. Dhoondho Goku ki photo", "- Paint kholo", "• banao", "4) save karo"].join(
      "\n",
    ),
  );
  assert.deepEqual(plan.steps, [
    "Dhoondho Goku ki photo",
    "Paint kholo",
    "banao",
    "save karo",
  ]);
});

test("one line is not a plan", () => {
  const plan = Plan.parse("just do it");
  assert.equal(plan.usable, false);
  assert.equal(plan.progress(), "");
  assert.equal(Plan.parse("").usable, false);
});

test("the progress line says which step of how many", () => {
  const plan = Plan.parse("open the browser\nfind a picture\nopen Paint");
  assert.equal(plan.progress(), "Step 1 of 3: open the browser");
  plan.advance();
  assert.equal(plan.progress(), "Step 2 of 3: find a picture");
  plan.advance();
  plan.advance();
  assert.equal(plan.finished, true);
  assert.equal(plan.progress(), "All 3 steps done.");
  // Advancing past the end stays at the end.
  plan.advance();
  assert.equal(plan.progress(), "All 3 steps done.");
});

test("a failure is pinned to the step it happened on", () => {
  const plan = Plan.parse("open the browser\nfind a picture\nopen Paint");
  plan.advance();
  assert.equal(plan.where(), "Step 2 of 3 (find a picture)");
});

test("a plan is capped so it stays a plan and not an essay", () => {
  const plan = Plan.parse(
    Array.from({ length: 30 }, (_, i) => "step " + (i + 1)).join("\n"),
  );
  assert.equal(plan.length, MAX_STEPS);
});

test("the spoken plan numbers every step, in order", () => {
  const plan = Plan.parse("open Chrome\nsearch Goku\nopen Paint");
  assert.equal(
    plan.spoken(),
    "Here is the plan: 1) open Chrome; 2) search Goku; 3) open Paint.",
  );
});

test("the bar moves with the work, even when the model never says next", () => {
  const plan = Plan.parse("open the browser\nfind a picture\nopen Paint");
  assert.equal(plan.progress(), "Step 1 of 3: open the browser");
  // The action says which step it belongs to, so the bar moves on its own.
  plan.track("Opening Paint");
  assert.equal(plan.progress(), "Step 3 of 3: open Paint");
  // A repeated or earlier action never moves the plan backwards.
  plan.track("opening the browser");
  assert.equal(plan.progress(), "Step 3 of 3: open Paint");
  assert.equal(plan.finished, false);
});

test("an action that names no step leaves the bar where it is", () => {
  const plan = Plan.parse("open the browser\nfind a picture\nopen Paint");
  plan.track("type hello");
  assert.equal(plan.progress(), "Step 1 of 3: open the browser");
  plan.track("");
  assert.equal(plan.progress(), "Step 1 of 3: open the browser");
  // The next step along is the one it can reach, not one it skipped over.
  plan.track("finding a picture of a Goku");
  assert.equal(plan.progress(), "Step 2 of 3: find a picture");
  plan.track("open Paint");
  assert.equal(plan.progress(), "Step 3 of 3: open Paint");
});

test("one line is not something to follow", () => {
  const plan = Plan.parse("just do it");
  assert.equal(plan.track("doing it"), "");
  assert.equal(plan.at, 0);
});

test("a failure says what was on screen at that moment", () => {
  const plan = Plan.parse("open the browser\nfind a picture\nopen Paint");
  plan.advance();
  assert.equal(
    plan.where(),
    "Step 2 of 3 (find a picture)",
  );
  assert.equal(
    screenNote({ app: "Paint", labels: ["Brush", "Colour", "Canvas"] }),
    ' At that moment the screen showed Paint with "Brush", "Colour", "Canvas".',
  );
  assert.equal(screenNote({ app: "Chrome", labels: [] }), " At that moment the app in front was Chrome.");
  assert.equal(
    screenNote({ labels: ["Save", "Cancel"] }),
    ' At that moment the screen showed "Save", "Cancel".',
  );
  // Nothing known says nothing, rather than something made up.
  assert.equal(screenNote({}), "");
  assert.equal(screenNote(), "");
});

test("a stopped plan is kept and picked up where it stopped", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "shadow-plan-")), "plan.json");
  const plan = Plan.parse("open the browser\nfind a picture\nopen Paint");
  plan.advance();
  plan.advance();
  saveResume(file, { plan, asked: "paint me a Goku" });
  const saved = loadResume(file);
  assert.equal(saved.asked, "paint me a Goku");
  assert.equal(saved.plan.progress(), "Step 3 of 3: open Paint");
  assert.deepEqual(saved.plan.remaining(), ["open Paint"]);
  assert.deepEqual(saved.plan.steps, plan.steps);
  clearResume(file);
  assert.equal(loadResume(file), null);
});

test("a finished plan has nothing left to resume, and a bad file is no plan", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "shadow-plan-")), "plan.json");
  const plan = Plan.parse("one step\nanother step");
  plan.advance();
  plan.advance();
  assert.deepEqual(plan.remaining(), []);
  assert.equal(saveResume(file, { plan, asked: "x" }), null);
  fs.writeFileSync(file, "not json");
  assert.equal(loadResume(file), null);
});
