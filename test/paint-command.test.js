const test = require("node:test");
const assert = require("node:assert/strict");
const { validate } = require("../app/commands");

test("a stroke is accepted with its points and keeps its style", () => {
  const steps = validate([
    { action: "paint", op: "stroke", points: [[10, 20], [30, 40]], mode: "watercolour", colour: "#d6336c", size: 40, opacity: 0.6 },
  ]);
  assert.equal(steps[0].op, "stroke");
  assert.equal(steps[0].points.length, 2);
  assert.equal(steps[0].size, 40);
  assert.equal(steps[0].opacity, 0.6);
});

test("a stroke with no points is refused", () => {
  assert.throws(() => validate([{ action: "paint", op: "stroke" }]), /1 and 4000 points/);
  assert.throws(() => validate([{ action: "paint", op: "stroke", points: [] }]), /1 and 4000 points/);
});

test("a colour that is not a hex value is refused", () => {
  assert.throws(
    () => validate([{ action: "paint", op: "stroke", points: [[1, 2]], colour: "red" }]),
    /hex value/,
  );
});

test("a fill with a colour that is not a hex value is refused, not painted black", () => {
  assert.throws(
    () => validate([{ action: "paint", op: "fill", x: 10, y: 12, colour: "red" }]),
    /hex value/,
  );
  const steps = validate([{ action: "paint", op: "fill", x: 10, y: 12, colour: "#d6336c" }]);
  assert.equal(steps[0].colour, "#d6336c");
});

test("a brush size outside the range is refused", () => {
  assert.throws(
    () => validate([{ action: "paint", op: "stroke", points: [[1, 2]], size: 900 }]),
    /1 to 400/,
  );
});

test("a fill needs a place to fill", () => {
  assert.throws(() => validate([{ action: "paint", op: "fill" }]), /where to fill/);
  const steps = validate([{ action: "paint", op: "fill", x: 10, y: 12 }]);
  assert.equal(steps[0].x, 10);
});

test("an unknown drawing action is refused", () => {
  assert.throws(() => validate([{ action: "paint", op: "sculpt" }]), /Say what to do in the drawing app/);
});

test("a style is one of the three, and nothing else", () => {
  assert.throws(() => validate([{ action: "paint", op: "mode", text: "oil" }]), /sketch, paint or watercolour/);
  const steps = validate([{ action: "paint", op: "mode", text: "watercolour" }]);
  assert.equal(steps[0].mode, "watercolour");
});

test("every field the drawing and the other new actions need is in the schema", () => {
  const { tool } = require("../app/commands");
  const fields = tool.parameters.properties.steps.items.properties;
  for (const name of [
    "points",
    "to",
    "name",
    "body",
    "count",
    "days",
    "mode",
    "colour",
    "size",
    "opacity",
    "page",
    "volume",
    "fraction",
    "query",
    "tags",
    "source",
  ])
    assert.ok(fields[name], name + " is missing from the tool schema, so the model cannot send it");
  assert.equal(fields.points.items.type, "object", "a point is an object Gemini can describe");
});

test("a stroke written as objects is read the same as pairs", () => {
  const { validate } = require("../app/commands");
  const steps = validate([
    { action: "paint", op: "stroke", points: [{ x: 10, y: 20 }, { x: 30, y: 40 }] },
  ]);
  assert.equal(steps[0].points.length, 2);
});
