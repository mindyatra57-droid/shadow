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

test("a check brings what it needs instead of finding it in /tmp", () => {
  const dir = path.join(__dirname, "..", "scripts");
  const attach = fs.readFileSync(path.join(dir, "check-attach.js"), "utf8");
  // This one used a preload that existed only on the machine where it was first
  // run, so anywhere else it tested nothing and reported a failed launch.
  assert.doesNotMatch(attach, /\/tmp\/audit\/bar-preload\.js/);
  assert.match(attach, /const preload = path\.join\(profile, "bar-preload\.js"\)/);
  assert.match(attach, /fs\.mkdirSync\(shots, \{ recursive: true \}\)/);
  for (const name of ["check-overlay.js", "audit-explorer.js", "audit-windows.js"]) {
    const source = fs.readFileSync(path.join(dir, name), "utf8");
    assert.match(
      source,
      /fs\.mkdirSync\("\/tmp\/audit", \{ recursive: true \}\)/,
      name + " writes screenshots into a folder it never makes",
    );
  }
});

test("no check writes its report into a folder that only this machine has", () => {
  const dir = path.join(__dirname, "..", "scripts");
  for (const name of fs.readdirSync(dir).filter((f) => /^(check|audit)-.*\.js$/.test(f))) {
    const source = fs.readFileSync(path.join(dir, name), "utf8");
    assert.doesNotMatch(source, /"\/downloads"/, name + " writes into /downloads");
  }
});
