const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const studio = require("../app/studio");

const PNG = "data:image/png;base64," + fs.readFileSync(path.join(__dirname, "fixtures", "pixel.png")).toString("base64");

test("a PNG lands where it was asked for", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-save-"));
  const file = path.join(dir, "nested", "drawing.png");
  const saved = await studio.writeImage(PNG, { target: file });
  assert.equal(saved.ok, true);
  assert.equal(saved.format, "png");
  assert.ok(fs.existsSync(file));
  assert.equal(fs.readFileSync(file).subarray(0, 4).toString("hex"), "89504e47");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a path with no extension gets the format's", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-save-"));
  const saved = await studio.writeImage(PNG, { target: path.join(dir, "drawing") });
  assert.match(saved.path, /drawing\.png$/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a JPEG is written as a JPEG", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-save-"));
  const jpeg = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==";
  const saved = await studio.writeImage(jpeg, { target: path.join(dir, "drawing.jpeg"), format: "jpeg" });
  assert.equal(saved.format, "jpeg");
  assert.equal(fs.readFileSync(saved.path).subarray(0, 3).toString("hex"), "ffd8ff");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("something that is not a picture is refused", async () => {
  await assert.rejects(() => studio.writeImage("data:image/png;base64,aGVsbG8=", {}), /not a PNG/);
  await assert.rejects(() => studio.writeImage("nope", {}), /did not send a picture/);
});
