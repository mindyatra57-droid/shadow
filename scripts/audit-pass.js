// One audit pass: every check in the repo, run against the built app, judged by
// assertions rather than by the script's own idea of success. Prints PASS or
// the exact failures, and exits non-zero if anything failed.
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const root = path.join(__dirname, "..");
// One pass takes longer than a single run allows, so it is split in two:
//   node scripts/audit-pass.js 1   tests, explorer, ops, save, attach, study
//   node scripts/audit-pass.js 2   the three windows
const part = String(process.argv[2] || "1");
const want = (n) => part === "all" || part === n;
const failures = [];
const ran = [];
const fail = (name, detail) => failures.push(name + ": " + detail);

// A window pass launches Electron over a virtual display, and the pass before
// it has only just asked its own Electron to exit. Launching the next one into
// that teardown is what made the second pass stall before printing its first
// check name, twice, then pass in 62 seconds when run again by hand. So the
// second pass waits for the first to be gone instead of racing it. This is part
// of the standard path: two passes, one after the other, no re-run needed.
const SETTLE_MS = 8000;
function settle() {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, SETTLE_MS);
}
if (part === "2") settle();

function launch(script, timeout) {
  const out = spawnSync(
    "xvfb-run",
    ["-a", path.join(root, "node_modules", ".bin", "electron"), path.join(root, "scripts", script)],
    { cwd: root, encoding: "utf8", timeout, maxBuffer: 40 * 1024 * 1024 },
  );
  // stdout and stderr are kept apart: a long JSON line must not be cut in two
  // by a warning the window wrote at the same moment.
  return {
    all: (out.stdout || "") + (out.stderr || ""),
    out: out.stdout || "",
    err: out.stderr || "",
    status: out.status,
    signal: out.signal,
    error: out.error ? String(out.error.message || out.error) : "",
  };
}

// What a launch that printed nothing actually did, for the failure message.
const NOISE = /(?:ERROR:|WARNING:|dbus|libva|Fontconfig|GPU|Vulkan|MESA|glx|Gtk|sandbox)/i;
function evidence(run) {
  const parts = [];
  if (run.error) parts.push(run.error);
  parts.push(
    (ranOutOfTime(run) ? "ran out of time, " : "") +
      "exit " +
      (run.status === null || run.status === undefined ? "none" : run.status) +
      (run.signal ? " on " + run.signal : ""),
  );
  const lines = (text) =>
    String(text || "")
      .replace(/\u001b\[[0-9;]*m/g, "")
      .split("\n")
      .map((one) => one.trim())
      .filter((one) => one && !NOISE.test(one) && !one.startsWith("AUDIT-JSON"));
  const line = lines(run.err)[0] || lines(run.out)[0];
  if (line) parts.push(line.slice(0, 200));
  return parts.join(", ");
}

// A window runs on a virtual display, which occasionally does not come up under
// load and leaves the launch with nothing to say. Such a launch is tried again,
// a couple of times, and every extra attempt is printed so a flaky window stays
// visible instead of disappearing. A launch that printed a marked line is never
// retried: a wrong answer must fail, not be re-rolled until it passes.
// A launch that was killed for running too long did start; trying it twice more
// would only make the pass nine minutes long instead of three. Only a launch
// that came back by itself with nothing to say is tried again.
const ranOutOfTime = (run) =>
  run.signal === "SIGTERM" ||
  Boolean(run.error && /ETIMEDOUT|timed? ?out/i.test(run.error));
// A script that reports in prose rather than a marked line says for itself
// whether the launch produced its answer. Judging those two by marked() alone
// launched them three times on every healthy pass and printed a warning that
// read exactly like a real missed start.
function electron(script, timeout = 120000, answered = marked) {
  let run = launch(script, timeout);
  let tries = 1;
  while (!answered(run) && tries < 3 && !ranOutOfTime(run)) {
    spawnSync(
      process.execPath,
      ["-e", "setTimeout(() => {}, 1500)"],
      { timeout: 20000 },
    );
    run = launch(script, timeout);
    tries += 1;
  }
  run.tries = tries;
  run.evidence = evidence(run);
  if (tries > 1)
    ran.push(
      "  " + script + ": launched again after " + (tries - 1) + " missed start(s)",
    );
  return run;
}

// A launch that never printed its answer is an environment failure, and says
// so with what it saw. It is never reported as a pass.
function missed(run) {
  return (
    "the window did not start cleanly after " +
    (run.tries || 1) +
    " tries (" +
    (run.evidence || "no output") +
    ")"
  );
}
// A window writes noise to stderr as well as its result, so each audit script
// prints its answer on one marked line and only that line is read.
function marked(text) {
  const body = text && typeof text === "object" ? text.out || "" : text;
  const line = String(body || "")
    .split("\n")
    .reverse()
    .find((one) => one.startsWith("AUDIT-JSON "));
  if (!line) return null;
  try {
    return JSON.parse(line.slice("AUDIT-JSON ".length));
  } catch {
    return null;
  }
}
function json(text) {
  return marked(text.out || text);
}

// 1. the test suite: no failures at all
if (want("1")) {
  ran.push("npm test");
  const out = spawnSync("npm", ["test"], { cwd: root, encoding: "utf8", timeout: 180000, maxBuffer: 60 * 1024 * 1024 });
  const text = (out.stdout || "") + (out.stderr || "");
  const failed = [...text.matchAll(/^not ok \d+ - (.+)$/gm)].map((m) => m[1].trim());
  // Every failure counts. This used to tolerate nine names that failed once on
  // machines without the demo fixtures; those files now run no tests at all, so
  // the list only stood between a real regression and the word PASS.
  if (failed.length) fail("tests", failed.join(" | "));
  const summary = /# pass (\d+)[\s\S]*?# fail (\d+)/.exec(text);
  if (!summary) fail("tests", "the suite printed no summary");
  else if (Number(summary[2]) !== 0) fail("tests", summary[2] + " failing");
  ran.push("  " + (summary ? summary[0].replace(/\s+/g, " ") : "no summary"));
}

// 2. the file explorer, on a real folder
if (want("1")) {
  ran.push("audit-explorer");
  const text = electron("audit-explorer.js");
  const result = json(text);
  if (!result) fail("explorer", missed(text));
  else {
    const at = (name) => (result.found.find((f) => f.name === name) || {}).got;
    const lnk = at("open a .lnk");
    if (!lnk || lnk.waiting !== true) fail("explorer", ".lnk opened without a question");
    const folder = at("delete a full folder");
    if (!folder || !/everything inside/.test(folder.question || "")) fail("explorer", "folder delete does not say what goes with it");
    const pasted = at("names after paste");
    if (!Array.isArray(pasted) || !pasted.includes("alpha (2).txt")) fail("explorer", "paste did not keep the original");
    const refused = at("rename onto an existing name");
    if (!refused || refused.ok !== false) fail("explorer", "rename onto an existing name was allowed");
  }
}

// 3. the three windows: the window follows Shadow, and stop stops
if (part === "all") settle();

if (want("2")) {
  ran.push("audit-windows");
  const text = electron("audit-windows.js", 180000);
  const result = json(text);
  if (!result) fail("windows", missed(text));
  else {
    const at = (name) => (result.found.find((f) => f.name === name) || {}).got;
    if (at("explorer: window pixels changed") !== true) fail("windows", "the file window did not redraw after Shadow moved it");
    if (at("explorer: page state after handle")?.dir !== at("explorer: handle(open two) reports")?.dir)
      fail("windows", "the page is still showing the old folder");
    const slow = at("terminal: slow ended");
    if (!slow || !(slow.ms < 4000)) fail("windows", "stop did not stop the command (" + (slow && slow.ms) + " ms)");
    const coded = at("terminal: encoded powershell");
    if (!coded || coded.waiting !== true) fail("windows", "encoded PowerShell ran without a question");
    const shadow = at("terminal: vssadmin");
    if (!shadow || shadow.waiting !== true) fail("windows", "shadow copies could be deleted without a question");
  }
}

// 4. the drawing app and the music app, every op they claim
if (want("1")) {
  ran.push("audit-ops");
  const text = electron("audit-ops.js");
  const rows = marked(text.out);
  if (!Array.isArray(rows)) fail("ops", missed(text));
  else
    for (const row of rows) {
      const [name, answer] = row;
      if (name.startsWith("paint") && name !== "paint state after clear" && (!answer || answer.ok !== true))
        fail("ops", name + " answered " + JSON.stringify(answer));
    }
}

// 5. saving a drawing as PNG and as JPEG
if (want("1")) {
  ran.push("check-save-formats");
  const text = electron(
    "check-save-formats.js",
    120000,
    (run) => /"format": "png"/.test(run.all) && /"format": "jpeg"/.test(run.all),
  );
  if (!/"format": "png"[\s\S]*?"exists": true/.test(text.all)) fail("save", "no PNG on disk");
  if (!/"format": "jpeg"[\s\S]*?"exists": true/.test(text.all)) fail("save", "no JPEG on disk");
}

// 6. the plus button and the files it carries
if (want("1")) {
  ran.push("check-attach");
  const text = electron("check-attach.js");
  const result = marked(text.out);
  if (!result) fail("attach", missed(text));
  else {
    if (result.buttonExists !== true) fail("attach", "there is no + button");
    if (!Array.isArray(result.chips) || result.chips.length !== 2) fail("attach", "the chips did not appear");
    if (!Array.isArray(result.afterRemove) || result.afterRemove.length !== 1) fail("attach", "a chip could not be taken off");
    const sent = (result.sent || [])[0];
    if (!sent || !Array.isArray(sent[2]) || sent[2][0] !== "/tmp/att/photo.png") fail("attach", "the file paths did not travel with the words");
    if (result.chipsAfter !== true) fail("attach", "the chips stayed after sending");
    if (!/Error copied/.test(String(result.copyError || ""))) fail("attach", "the copy-error action did not answer");
    if (!/self-update/i.test(String(result.secretPlaceholder || "")))
      fail("attach", "the bar does not ask for the owner password in plain words");
  }
}

// 8. the marks Shadow draws on the screen
if (want("1")) {
  ran.push("check-overlay");
  const text = electron("check-overlay.js");
  const result = marked(text.out);
  if (!result) fail("overlay", missed(text));
  else {
    if (!Array.isArray(result.marks) || result.marks.length !== 3) fail("overlay", "not every mark was drawn");
    if (result.labelText !== "Click Save") fail("overlay", "the label lost its words");
    if (result.svgLines !== 1) fail("overlay", "the line is missing");
    if (result.afterClear !== 0) fail("overlay", "clearing left marks behind");
  }
}

// 8b. owner mode and his two pages, on the words he actually says
if (want("1")) {
  ran.push("check-owner-mode");
  const out = spawnSync(
    process.execPath,
    [path.join(root, "scripts", "check-owner-mode.js")],
    { cwd: root, encoding: "utf8", timeout: 30000 },
  );
  const result = marked(out.stdout || "");
  if (!result) fail("owner mode", "the check printed no result: " + (out.stderr || "").trim().slice(0, 200));
  else {
    const portfolio = "https://dhairy-portfolio.vercel.app/";
    const instagram = "https://www.instagram.com/webdeveloper1108";
    if (result.portfolio !== portfolio) fail("owner mode", "the portfolio address is not his: " + result.portfolio);
    if (result.instagram !== instagram) fail("owner mode", "the Instagram address is not his: " + result.instagram);
    for (const one of result.gate)
      if (one.kind !== "owner" || one.op !== "ask")
        fail("owner mode", '"' + one.said + '" did not ask for the password');
    if (result.asked?.op !== "ask") fail("owner mode", "asking for owner mode did not ask for the password");
    if (!result.waiting) fail("owner mode", "asking for the password switched owner mode on by itself");
    if (result.wrong) fail("owner mode", "a wrong password was accepted");
    if (!result.right) fail("owner mode", "the right password was not accepted");
    if (!result.panelOk) fail("owner mode", "the owner panel is missing its records or its privacy line");
    if (result.panelPanel?.op !== "panel") fail("owner mode", '"owner panel" did not open the panel');
    if (!result.updater) fail("owner mode", "the app has no self-update path for the owner");
    for (const one of result.ownerSteps)
      if (!one.accepted) fail("owner mode", "the model cannot send owner op " + one.op);
    for (const one of result.pages) {
      const wanted = /instagram/i.test(one.text) ? instagram : portfolio;
      if (one.became !== "open" || one.url !== wanted)
        fail("owner mode", '"' + one.text + '" became ' + one.became + " " + one.url);
      if (!one.accepted) fail("owner mode", '"' + one.text + '" is not a step the app accepts');
    }
    if (!result.ownerParagraphOff) fail("owner mode", "the owner paragraph is there without the gate");
    if (!result.ownerParagraphOn) fail("owner mode", "the owner paragraph is missing after the gate");
    if (!result.assertsOwnerMode) fail("owner mode", "the owner persona does not say owner mode exists");
    if (!result.forbidsInventedAddress) fail("owner mode", "the prompt still allows an invented address");
  }
}

// 8c. nothing installs that cannot be authenticated
if (want("1")) {
  ran.push("check-artifacts");
  const out = spawnSync(
    process.execPath,
    [path.join(root, "scripts", "check-artifacts.js")],
    { cwd: root, encoding: "utf8", timeout: 60000 },
  );
  const result = marked(out.stdout || "");
  if (!result) fail("artifacts", "no result");
  else {
    if (!result.downloadUrlPinned)
      fail("artifacts", "the download address is not built from his repository: " + result.feedUrl);
    for (const [name, refused] of Object.entries(result.manifestRefused || {}))
      if (!refused) fail("artifacts", "a manifest with a " + name + " was accepted");
    if (!result.manifestAcceptsGood) fail("artifacts", "a correct manifest was refused");
    if (result.offeredDraft || result.offeredPrerelease || result.offeredWrongName)
      fail("artifacts", "a draft, a prerelease or a differently named asset was offered");
    if (result.installedOnFailure) fail("artifacts", "an update was installed when the catalog could not be read");
    if (!result.escapeRefused) fail("artifacts", "a bundle that writes outside the app was not refused");
    if (!result.brokenRolledBack) fail("artifacts", "a broken bundle was not taken back cleanly");
    if (!result.goodApplied) fail("artifacts", "a good bundle was not applied");
  }
}

// 8c2. every line compiles, every module resolves
if (want("1")) {
  ran.push("check-code");
  const out = spawnSync(process.execPath, [path.join(root, "scripts", "audit-code.js")], {
    cwd: root,
    encoding: "utf8",
    timeout: 60000,
  });
  const result = marked(out.stdout || "");
  if (!result) fail("code", "no result");
  else {
    if (result.syntax.length) fail("code", result.syntax.length + " file(s) do not compile: " + result.syntax[0].name + " " + result.syntax[0].reason);
    const appMissing = result.missing.filter((one) => !one.name.startsWith("test/"));
    if (appMissing.length) fail("code", "a module does not resolve: " + appMissing[0].name + " -> " + appMissing[0].module);
    if (result.duplicates.length) fail("code", "two top-level bindings share a name in " + result.duplicates[0].name);
  }
}

// 8d. the owner panel opens, reads through its own door, and draws every record
if (want("1")) {
  ran.push("check-owner-panel-ui");
  const text = electron("check-owner-panel-ui.js");
  const result = marked(text.out);
  if (!result) fail("owner panel", missed(text));
  else
    for (const key of ["hasDevice", "hasGate", "hasError", "hasHealth", "hasTokens", "hasAbilities", "hasBackup", "hasPrivacy"])
      if (!result[key]) fail("owner panel", "the panel is missing " + key.replace(/^has/, ""));
}

// 9. his own links, by the name he calls them
if (want("1")) {
  ran.push("check-links");
  const out = spawnSync(process.execPath, [path.join(root, "scripts", "check-links.js")], {
    cwd: root,
    encoding: "utf8",
    timeout: 30000,
  });
  const result = marked(out.stdout || "");
  if (!result) fail("links", "no result");
  else {
    const instagram = "https://www.instagram.com/webdeveloper1108";
    const portfolio = "https://dhairy-portfolio.vercel.app/";
    if (result.instagram !== instagram) fail("links", "the Instagram address is not his profile: " + result.instagram);
    if (result.portfolio !== portfolio) fail("links", "the portfolio address is not the clean one: " + result.portfolio);
    for (const one of result.answered) {
      if (one.kind !== "open") fail("links", '"' + one.said + '" did not open anything');
      const wanted = /instagram|insta|profile/i.test(one.said) ? instagram : portfolio;
      if (one.url !== wanted) fail("links", '"' + one.said + '" opened ' + one.url);
    }
    for (const one of result.refused)
      if (one.kind !== "none") fail("links", '"' + one.said + '" should not open his page');
  }
}

// 10. a folder of songs handed over, saved as a playlist, played by "play kar"
if (want("1")) {
  ran.push("check-playlist");
  const text = electron("check-playlist.js");
  const result = marked(text.out);
  if (!result) fail("playlist", missed(text));
  else {
    if (!result.made || result.made.ok !== true) fail("playlist", "the folder was not saved as a playlist");
    else if (result.made.songs !== 2) fail("playlist", "the playlist holds " + result.made.songs + " songs, not 2");
    if (!result.playlist || !result.playlist.some((one) => one.endsWith(":2"))) fail("playlist", "the playlist is not in the app");
    if (!result.view || result.view.kind !== "playlist") fail("playlist", "the playlist is not the view");
    if (result.played !== true) fail("playlist", "play kar did not start it");
    if (result.now !== "Kesariya") fail("playlist", "the song name lost its case: " + result.now);
  }
}

// 7. reading, notes and cards in their windows
if (want("1")) {
  ran.push("check-study-apps");
  const text = electron(
    "check-study-apps.js",
    120000,
    (run) => /cards from page/.test(run.all) && /reader open again/.test(run.all),
  );
  // This one writes words rather than a marked line. A launch that said none of
  // them is the environment failing, and says so; a launch that said some of
  // them is the app failing, and names which part.
  const said = /cards from page/.test(text.all);
  const read = /reader open again/.test(text.all);
  if (!said && !read) fail("study", missed(text));
  else {
    if (!said) fail("study", "the study apps did not run");
    if (!read) fail("study", "the reader did not open a PDF");
    // Those two lines are printed with the answer, so they only mean something
    // when the run finished cleanly: a step that reported failure ends it
    // non-zero, and a run that died half way leaves no answer to read.
    if (text.status !== 0)
      fail("study", "the check ended with " + text.status + ": " + (text.err || "").trim().split("\n").slice(-1)[0]);
  }
}

console.log(ran.join("\n"));
if (failures.length) {
  console.log("\nFAILURES");
  for (const line of failures) console.log("  " + line);
  process.exit(1);
}
console.log("\nPASS: every audit check held");
