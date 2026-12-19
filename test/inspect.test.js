const test = require("node:test");
const assert = require("node:assert/strict");

const inspect = require("../app/inspect");

// Words as the OCR hands them over: a rect in frame pixels, a confidence, and
// the end-of-line flag.
function word(text, left, top, confidence = 0.95, end = true) {
  return {
    text,
    confidence,
    flags: end ? 2 : 0,
    rect: { left, top, right: left + 40, bottom: top + 14 },
  };
}

test("a row of words becomes one named control at its own position", () => {
  const map = inspect.mapOf({
    words: [word("Brush", 100, 100, 0.95, false), word("size", 150, 100)],
    width: 1000,
    height: 800,
  });
  assert.equal(map.controls.length, 1);
  assert.equal(map.controls[0].label, "Brush size");
  assert.ok(map.controls[0].x > 100 && map.controls[0].x < 250);
});

test("controls come back in reading order, top to bottom", () => {
  const map = inspect.mapOf({
    words: [
      word("File", 10, 300),
      word("Home", 10, 20),
      word("View", 10, 60),
    ],
    width: 1000,
    height: 800,
  });
  assert.deepEqual(
    map.controls.map((c) => c.label),
    ["Home", "View", "File"],
  );
});

test("a guess is not a control: low-confidence text is dropped", () => {
  const map = inspect.mapOf({
    words: [word("Save", 10, 10, 0.3), word("Open", 10, 40, 0.9)],
    width: 1000,
    height: 800,
  });
  assert.deepEqual(
    map.controls.map((c) => c.label),
    ["Open"],
  );
});

test("an empty or unreadable frame says so instead of inventing a map", () => {
  assert.equal(inspect.describe(inspect.mapOf({ words: [], width: 0, height: 0 })), "I could not find any controls in this window.");
  assert.deepEqual(inspect.mapOf({ words: [], width: 800, height: 600 }).controls, []);
});

test("the map is kept per app for the session, and replaced on a new read", () => {
  const maps = new inspect.Maps();
  maps.remember("Paint", inspect.mapOf({ words: [word("Brush", 10, 10)], width: 800, height: 600 }));
  assert.equal(maps.get("paint").controls[0].label, "Brush");
  maps.remember("Paint", inspect.mapOf({ words: [word("Pencil", 10, 10)], width: 800, height: 600 }));
  assert.equal(maps.get("Paint").controls[0].label, "Pencil");
  assert.equal(maps.get("Paint").controls.length, 1);
  assert.equal(maps.get("Notepad"), null);
  assert.equal(maps.forget("paint"), true);
  assert.equal(maps.get("Paint"), null);
});

test("a selected tool is offered as a guess only when exactly one is named", () => {
  const one = inspect.mapOf({
    words: [word("Brush", 10, 10), word("Colour", 10, 40)],
    width: 800,
    height: 600,
  });
  assert.equal(inspect.guessSelected(one).tool, "Brush");
  assert.equal(inspect.guessSelected(one).sure, false);
  const two = inspect.mapOf({
    words: [word("Brush", 10, 10), word("Eraser", 10, 40)],
    width: 800,
    height: 600,
  });
  assert.equal(inspect.guessSelected(two).tool, "");
});

test("a long list of controls is capped in the answer, not in the map", () => {
  const words = Array.from({ length: 60 }, (_, i) => word("Item " + i, 10, i * 20));
  const map = inspect.mapOf({ words, width: 800, height: 1400 });
  assert.equal(map.controls.length, 60);
  const said = inspect.describe(map, { limit: 10 });
  assert.match(said, /and 50 more/);
});
