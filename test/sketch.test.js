const test = require("node:test");
const assert = require("node:assert/strict");

const sketch = require("../app/sketch");

// A white picture with black ink at the given pixels, in the BGRA order
// Electron hands over.
function picture(width, height, marks) {
  const bmp = Buffer.alloc(width * height * 4, 255);
  for (const [x, y] of marks) {
    const p = (y * width + x) * 4;
    bmp[p] = 0;
    bmp[p + 1] = 0;
    bmp[p + 2] = 0;
    bmp[p + 3] = 255;
  }
  return bmp;
}

test("a straight line comes back as one short path, not a pile of points", () => {
  const marks = [];
  for (let i = 8; i < 56; i++) marks.push([i, i]);
  const paths = sketch.pathsFromBitmap(picture(64, 64, marks), 64, 64);
  // An edge runs down both sides of a one-pixel line, so the stroke may be
  // walked as one path or two. What matters is that it is a line, not a pile.
  assert.ok(paths.length >= 1 && paths.length <= 2);
  const total = paths.reduce((n, path) => n + path.length, 0);
  assert.ok(total >= 2 && total <= 8);
  // The diagonal runs corner to corner of the ink, on the 0-1000 grid.
  const xs = paths[0].map((p) => p[0]);
  assert.ok(Math.min(...xs) < 200 && Math.max(...xs) > 800);
});

test("a square comes back as a closed path around the square", () => {
  const marks = [];
  for (let x = 40; x <= 56; x++) {
    marks.push([x, 10]);
    marks.push([x, 26]);
  }
  for (let y = 10; y <= 26; y++) {
    marks.push([40, y]);
    marks.push([56, y]);
  }
  const paths = sketch.pathsFromBitmap(picture(64, 64, marks), 64, 64);
  const square = paths[0];
  const first = square[0];
  const last = square[square.length - 1];
  assert.ok(Math.hypot(first[0] - last[0], first[1] - last[1]) < 80);
  for (const [x, y] of square) {
    // The edge sits a pixel outside the ink, which is what an outline is.
    assert.ok(x >= 590 && x <= 920, "x inside the square's column band");
    assert.ok(y >= 120 && y <= 450, "y inside the square's row band");
  }
});

test("every point is on the 0-1000 grid the app draws with", () => {
  const marks = [];
  for (let i = 0; i < 40; i++) marks.push([i + 5, 30]);
  for (let i = 0; i < 40; i++) marks.push([30, i + 5]);
  const paths = sketch.pathsFromBitmap(picture(48, 48, marks), 48, 48);
  for (const path of paths)
    for (const [x, y] of path) {
      assert.ok(Number.isInteger(x) && x >= 0 && x <= 1000);
      assert.ok(Number.isInteger(y) && y >= 0 && y <= 1000);
    }
});

test("a blank picture draws nothing at all", () => {
  assert.deepEqual(sketch.pathsFromBitmap(picture(32, 32, []), 32, 32), []);
});

test("a busy picture is capped so one drawing cannot run for minutes", () => {
  // Many continuous lines: real strokes, more of them than the budget allows.
  const marks = [];
  for (let y = 2; y < 62; y += 4) for (let x = 2; x < 62; x++) marks.push([x, y]);
  const paths = sketch.pathsFromBitmap(picture(64, 64, marks), 64, 64, {
    maxPoints: 60,
  });
  const total = paths.reduce((n, path) => n + path.length, 0);
  assert.ok(total <= 60, "kept inside the budget");
  assert.ok(paths.length > 0);
});

test("specks of noise are not strokes", () => {
  // A scattering of single dark pixels is what a photo edge map looks like.
  const marks = [];
  for (let y = 2; y < 62; y += 3) for (let x = 2; x < 62; x += 2) marks.push([x, y]);
  const paths = sketch.pathsFromBitmap(picture(64, 64, marks), 64, 64);
  assert.equal(paths.length, 0);
});

test("line art is traced from its ink, one path per stroke, not two", () => {
  const marks = [];
  for (let i = 8; i < 56; i++) marks.push([i, i]);
  const paths = sketch.pathsFromBitmap(picture(64, 64, marks), 64, 64, { mode: "ink" });
  assert.equal(paths.length, 1);
  assert.ok(paths[0].length <= 4);
});

test("the longest path comes first, so the shape appears before the detail", () => {
  const marks = [];
  for (let i = 2; i < 62; i++) marks.push([i, 60]);
  for (let i = 2; i < 10; i++) marks.push([2, i]);
  const paths = sketch.pathsFromBitmap(picture(64, 64, marks), 64, 64);
  assert.ok(paths.length >= 2);
  assert.ok(paths[0].length >= paths[1].length);
});
