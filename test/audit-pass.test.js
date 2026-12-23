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

test("a launch is judged by the answer its own script prints", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "..", "scripts", "audit-pass.js"),
    "utf8",
  );
  // Two checks report in prose, not on a marked line. Judging them by the
  // marked line alone relaunched them three times on every healthy pass and
  // printed a warning that read exactly like a real missed start.
  assert.match(
    source,
    /function electron\(script, timeout = 120000, answered = marked\)/,
  );
  for (const script of ["check-save-formats.js", "check-study-apps.js"])
    assert.match(
      source,
      new RegExp('electron\\(\\s*"' + script.replace(".", "\\.") + '",\\s*120000,'),
      script + " is relaunched unless it is judged by its own answer",
    );
  // Every block that reports a missed start must name a launch it holds.
  assert.doesNotMatch(source, /fail\("owner mode", missed\(text\)\)/);
});

test("the study check needs its run to finish cleanly, not just its label", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "..", "scripts", "audit-pass.js"),
    "utf8",
  );
  // The two lines it reads are printed with the answer, so a failed step that
  // still printed its label would otherwise read as a pass.
  assert.match(source, /if \(text\.status !== 0\)/);
  assert.match(source, /fail\("study", "the check ended with "/);
});
