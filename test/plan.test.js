const test = require("node:test");
const assert = require("node:assert/strict");

const { Plan, MAX_STEPS } = require("../app/plan");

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
