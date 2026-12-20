const test = require("node:test");
const assert = require("node:assert/strict");
const apps = require("../app/app-map");

test("each of his ten apps lands on the job it does", () => {
  const cases = [
    ["Paint", "draw"],
    ["VLC Media Player", "music"],
    ["VS Code", "write"],
    ["PowerShell", "commands"],
    ["Chrome", "web"],
    ["Notepad", "notes"],
    ["File Explorer", "files"],
    ["Python", "commands"],
    ["Git", "commands"],
    ["OBS Studio", "record"],
  ];
  for (const [name, role] of cases) assert.equal(apps.forName(name)?.role, role, name);
});

test("the answer says which app does it, and whether it is Shadow's own", () => {
  const draw = apps.answer("paint");
  assert.equal(draw.known, true);
  assert.equal(draw.app, "studio");
  assert.equal(draw.action, "paint");
  assert.match(draw.line, /my own studio app/);
  const write = apps.answer("vs code");
  assert.equal(write.app, null);
  assert.match(write.line, /drive VS Code/);
});

test("an app Shadow has no job for says so plainly", () => {
  const answer = apps.answer("Photoshop");
  assert.equal(answer.known, false);
  assert.match(answer.line, /do not have an app for that/);
});

test("a name it does not know at all is not a guess", () => {
  assert.equal(apps.forName(""), null);
  assert.equal(apps.forName("something else entirely"), null);
});

test("every role is described once, for the model", () => {
  const line = apps.describe();
  for (const entry of apps.list()) assert.ok(line.includes(entry.role), entry.role);
  assert.match(line, /draw .*: my own studio app/);
});
