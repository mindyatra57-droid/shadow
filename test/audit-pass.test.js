const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// The audit pass decides whether the machine pass is green, so it must not
// carry a list of test failures it is willing to overlook: a stale list turns a
// real regression into the word PASS.
test("the audit pass tolerates no failing test", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "..", "scripts", "audit-pass.js"),
    "utf8",
  );
  assert.doesNotMatch(source, /const known\s*=\s*\[/);
  assert.doesNotMatch(source, /failed\.filter\(/);
  assert.match(source, /if \(failed\.length\) fail\("tests"/);
  assert.match(source, /if \(!summary\) fail\("tests"/);
  assert.match(source, /Number\(summary\[2\]\) !== 0/);
});
