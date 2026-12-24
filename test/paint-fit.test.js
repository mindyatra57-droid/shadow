// The drawing sheet has to be the window it is shown in, and a stroke has to
// stay on the paper. Both were his own words on 19 December: too fast, going
// off-canvas. These assertions pin the shape of that fix so a later change
// cannot quietly put a fixed sheet back inside a smaller window.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (name) => fs.readFileSync(path.join(__dirname, "..", "app", name), "utf8");

test("the sheet fills the space it is given, not a fixed size", () => {
  const page = read("paint.html");
  assert.match(page, /canvas \{[^}]*width: 100%[^}]*height: 100%/);
  assert.match(page, /\.paper \{[^}]*flex: 1/);
  // The old page scrolled the sheet instead of fitting it.
  assert.doesNotMatch(page, /main \{[^}]*overflow: auto/);
});

test("the bitmap follows its own box, so the pixels on screen and the sheet agree", () => {
  const page = read("paint.js");
  assert.match(page, /new ResizeObserver\(\(\) => fit\(\)\)\.observe\(canvas\)/);
  assert.match(page, /function fit\(\)/);
  assert.match(page, /devicePixelRatio/);
});

test("a stroke stops at the edge instead of recording points off the paper", () => {
  const page = read("paint.js");
  const clamp = /function clampToSheet\(point\) \{[\s\S]*?Math\.max\(0, Math\.min\(canvas\.width[\s\S]*?Math\.max\(0, Math\.min\(canvas\.height/;
  assert.match(page, clamp, "the clamp holds a point on the canvas");
  assert.match(page, /function pointAt\(event\) \{[\s\S]*?clampToSheet/, "every pointer position goes through it");
  // Every pointer position goes through it.
  assert.match(page, /points: \[pointAt\(event\)\]/);
  assert.match(page, /const point = pointAt\(position\)/);
  // A refused capture must not cost the stroke.
  assert.match(page, /try \{\s*canvas\.setPointerCapture\(event\.pointerId\);\s*\} catch \{\}/);
});

test("a fast stroke draws every position the browser hands over", () => {
  const page = read("paint.js");
  assert.match(page, /getCoalescedEvents/);
  // The stroke carries on from the last point already drawn rather than being
  // redrawn from the last three.
  assert.match(page, /drawing\.points\.slice\(from\)/);
  assert.doesNotMatch(page, /points\.slice\(-3\)/);
});

test("Shadow's own strokes are clamped the same way a hand's are", () => {
  const page = read("paint.js");
  assert.match(page, /function clampToSheet\(point\)/);
  assert.match(page, /core\.readStroke\(command\.points\)\.map\(clampToSheet\)/);
  // One clamp, not two that can drift apart.
  assert.match(page, /return clampToSheet\(\{/);
});

test("the drawing window fits the screen it opens on", () => {
  const studio = read("studio.js");
  assert.match(studio, /function sheetSize\(\)/);
  assert.match(studio, /workArea/);
  assert.match(studio, /\.\.\.sheetSize\(\)/);
});
