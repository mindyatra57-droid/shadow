const test = require("node:test");
const assert = require("node:assert/strict");
const light = require("../app/light");

const MB = 1024 * 1024;

test("a small machine turns light mode on by itself", () => {
  const answer = light.decide({ setting: "auto", total: 4 * 1024 * MB, free: 1200 * MB });
  assert.equal(answer.on, true);
  assert.match(answer.why, /4 GB/);
});

test("a machine with room leaves it off", () => {
  const answer = light.decide({ setting: "auto", total: 16 * 1024 * MB, free: 9000 * MB });
  assert.equal(answer.on, false);
});

test("a machine with no free memory turns it on even when it has plenty", () => {
  const answer = light.decide({ setting: "auto", total: 16 * 1024 * MB, free: 300 * MB });
  assert.equal(answer.on, true);
  assert.match(answer.why, /300 MB/);
});

test("his own setting wins over the machine", () => {
  assert.equal(light.decide({ setting: "off", total: 4 * 1024 * MB, free: 900 * MB }).on, false);
  assert.equal(light.decide({ setting: "on", total: 64 * 1024 * MB, free: 30000 * MB }).on, true);
});
