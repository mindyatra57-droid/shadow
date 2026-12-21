const test = require("node:test");
const assert = require("node:assert/strict");

test("owner mode is off until the password is checked, and says nothing until then", () => {
  const owner = require("../app/owner");
  owner.leave();
  assert.equal(owner.on(), false);
  assert.equal(owner.note(), "");
});

test("owner mode adds one paragraph, and it loosens no safety rule", () => {
  const owner = require("../app/owner");
  owner.enter();
  const note = owner.note();
  assert.equal(owner.on(), true);
  assert.match(note, /owner/);
  assert.match(note, /real bug/);
  assert.match(note, /self-update/);
  assert.match(note, /no safety rule is loosened/);
  owner.leave();
});

test("the persona carries the owner paragraph only when the owner is talking", () => {
  const owner = require("../app/owner");
  const { instructions, withOwner } = require("../app/realtime");
  owner.leave();
  assert.equal(withOwner(instructions), instructions);
  owner.enter();
  assert.ok(withOwner(instructions).length > instructions.length);
  assert.match(withOwner(instructions), /Owner mode is on: you are talking to Dhairy Vairagi/);
  owner.leave();
});
