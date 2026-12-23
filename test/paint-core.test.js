const test = require("node:test");
const assert = require("node:assert/strict");

const paint = require("../app/paint-core");

test("a stroke becomes dabs no further apart than a quarter of their width", () => {
  const marks = paint.dabs([{ x: 0, y: 0 }, { x: 100, y: 0 }], { size: 10, mode: "paint" });
  assert.ok(marks.length > 20);
  for (let i = 1; i < marks.length; i++)
    assert.ok(Math.abs(marks[i].x - marks[i - 1].x) <= 2.5 + 0.001);
  assert.equal(marks[0].r, 5);
});

test("sketch is thinner in the middle of a stroke than at its ends", () => {
  const marks = paint.dabs([{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 80, y: 0 }], {
    size: 20,
    mode: "sketch",
  });
  const radii = marks.map((mark) => mark.r);
  assert.ok(Math.max(...radii) > Math.min(...radii) * 1.2);
});

test("watercolour puts several faint, uneven marks at each point", () => {
  const marks = paint.dabs([{ x: 0, y: 0 }, { x: 30, y: 0 }], {
    size: 40,
    mode: "watercolour",
    seed: 7,
  });
  assert.ok(marks.length >= 4, "several marks, even for a short stroke");
  for (const mark of marks) assert.ok(mark.alpha < 0.1, "each mark is faint");
  const offsets = new Set(marks.map((mark) => mark.y.toFixed(2)));
  assert.ok(offsets.size > 3, "the marks are scattered, not a clean circle");
});

test("the same seed draws the same watercolour twice", () => {
  const one = paint.dabs([{ x: 0, y: 0 }, { x: 20, y: 20 }], {
    size: 30,
    mode: "watercolour",
    seed: "abc",
  });
  const two = paint.dabs([{ x: 0, y: 0 }, { x: 20, y: 20 }], {
    size: 30,
    mode: "watercolour",
    seed: "abc",
  });
  assert.deepEqual(one, two);
});

test("a curve is smoothed into more points than it was given", () => {
  const out = paint.smooth([
    { x: 0, y: 0 },
    { x: 10, y: 10 },
    { x: 20, y: 0 },
  ]);
  assert.ok(out.length > 3);
  assert.equal(out[0].x, 0);
  assert.equal(out.at(-1).x, 20);
});

test("a line with bad points is cleaned instead of crashing", () => {
  assert.deepEqual(paint.smooth([{ x: 1, y: 2 }, { x: "no", y: 3 }, null]), [{ x: 1, y: 2 }]);
  assert.deepEqual(paint.dabs([]), []);
});

test("colours read, mix and clamp as expected", () => {
  assert.deepEqual(paint.hexToRgb("#ff8000"), { r: 255, g: 128, b: 0 });
  assert.deepEqual(paint.hexToRgb("f80"), { r: 255, g: 136, b: 0 });
  assert.deepEqual(paint.hexToRgb("not a colour"), { r: 0, g: 0, b: 0 });
  assert.equal(paint.mix("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(paint.mix("#000000", "#ffffff", 0), "#000000");
  assert.equal(paint.mix("#000000", "#ffffff", 5), "#ffffff");
});

test("a fill covers the shape it was clicked inside and stops at the edge", () => {
  const width = 9;
  const height = 9;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  // Draw a black border box from (2,2) to (6,6).
  const set = (x, y) => {
    const offset = (y * width + x) * 4;
    data[offset] = 0;
    data[offset + 1] = 0;
    data[offset + 2] = 0;
  };
  for (let i = 2; i <= 6; i++) {
    set(i, 2);
    set(i, 6);
    set(2, i);
    set(6, i);
  }
  const changed = paint.floodFill(data, width, height, 4, 4, "#ff0000");
  assert.equal(changed, 9, "the 3x3 inside");
  const inside = (4 * width + 4) * 4;
  assert.equal(data[inside], 255);
  assert.equal(data[inside + 1], 0);
  const outside = (0 * width + 0) * 4;
  assert.equal(data[outside], 255, "outside the box is untouched");
  assert.equal(data[outside + 1], 255);
});

test("a fill on nothing, or outside the canvas, does nothing", () => {
  const data = new Uint8ClampedArray(4 * 4 * 4).fill(255);
  assert.equal(paint.floodFill(data, 4, 4, 1, 1, "#ffffff"), 0);
  assert.equal(paint.floodFill(data, 4, 4, 99, 99, "#000000"), 0);
});

test("a saved drawing is named with the app's name and the moment", () => {
  // Built from local parts, so the name has to read the person's own clock. The
  // old test used a UTC instant and passed only because it pinned UTC's text.
  const brand = require("../app/brand-data");
  const name = paint.fileName(new Date(2026, 11, 20, 10, 0, 0));
  assert.equal(name, brand.name + "-drawing-2026-12-20T10-00-00.png");
});

test("a stroke from outside is read as points, or refused", () => {
  assert.deepEqual(paint.readStroke([[1, 2], { x: 3, y: 4 }]), [
    { x: 1, y: 2 },
    { x: 3, y: 4 },
  ]);
  assert.throws(() => paint.readStroke("nope"), /list of points/);
  assert.throws(() => paint.readStroke([]), /at least one point/);
  assert.equal(paint.readStroke([[1, 2], ["x", "y"]]).length, 1);
});

test("a drawing saves as PNG by default and as a JPEG when asked", () => {
  const moment = new Date(2026, 11, 20, 10, 0, 0);
  const stem = require("../app/brand-data").name + "-drawing-2026-12-20T10-00-00";
  assert.equal(paint.fileName(moment, "png"), stem + ".png");
  assert.equal(paint.fileName(moment, "jpeg"), stem + ".jpeg");
  assert.equal(paint.fileName(moment, "JPG"), stem + ".jpeg");
  assert.throws(() => paint.extensionFor("gif"), /PNG or JPEG/);
});
