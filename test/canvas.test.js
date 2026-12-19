const test = require("node:test");
const assert = require("node:assert/strict");

const canvas = require("../app/canvas");

// A picture with one flat area, in BGRA, the way Electron hands it over.
function picture(width, height, paint) {
  const bmp = Buffer.alloc(width * height * 4, 0);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint(x, y);
      const p = (y * width + x) * 4;
      bmp[p] = b;
      bmp[p + 1] = g;
      bmp[p + 2] = r;
      bmp[p + 3] = 255;
    }
  return bmp;
}

const white = [255, 255, 255];

test("a blank canvas under a ribbon is found, with the ribbon cut away", () => {
  const width = 800;
  const height = 600;
  const bmp = picture(width, height, (x, y) => {
    if (y < 100) return [230, 230, 235]; // the ribbon
    if (y > 560) return [200, 200, 205]; // the status bar
    return white;
  });
  const answer = canvas.findCanvas({
    bitmap: bmp,
    width,
    height,
    client: { x: 0, y: 0, width, height },
  });
  assert.equal(answer.ok, true);
  assert.ok(answer.rect.y >= 100, "the ribbon is not part of the canvas");
  assert.ok(answer.rect.height > 300);
});

test("a page of text is not a canvas", () => {
  const width = 800;
  const height = 600;
  const bmp = picture(width, height, (x, y) =>
    (x + y) % 7 === 0 ? [20, 20, 20] : white,
  );
  const answer = canvas.findCanvas({
    bitmap: bmp,
    width,
    height,
    client: { x: 0, y: 0, width, height },
  });
  assert.equal(answer.ok, false);
  assert.equal(answer.reason, "not_one_colour");
});

test("a window too small to hold a drawing is refused", () => {
  const answer = canvas.findCanvas({
    bitmap: Buffer.alloc(100 * 100 * 4),
    width: 100,
    height: 100,
    client: { x: 0, y: 0, width: 100, height: 100 },
  });
  assert.equal(answer.ok, false);
  assert.equal(answer.reason, "too_small");
});

test("a stroke outside the canvas is refused, and one inside is kept", () => {
  const rect = { x: 100, y: 100, width: 400, height: 300 };
  assert.equal(
    canvas.insideCanvas(
      [
        { x: 150, y: 150 },
        { x: 450, y: 350 },
      ],
      rect,
    ),
    true,
  );
  assert.equal(
    canvas.insideCanvas(
      [
        { x: 150, y: 150 },
        { x: 600, y: 200 },
      ],
      rect,
    ),
    false,
  );
});

test("clipping pulls a stray point back inside instead of letting it through", () => {
  const rect = { x: 100, y: 100, width: 400, height: 300 };
  assert.deepEqual(
    canvas.clipToCanvas(
      [
        { x: 0, y: 0 },
        { x: 900, y: 900 },
      ],
      rect,
    ),
    [
      { x: 100, y: 100 },
      { x: 500, y: 400 },
    ],
  );
});
