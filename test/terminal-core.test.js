const test = require("node:test");
const assert = require("node:assert/strict");

const core = require("../app/terminal-core");

test("a command that deletes asks first, and says why", () => {
  for (const command of [
    "rm -rf build",
    "del report.txt",
    "Remove-Item -Recurse C:\\temp",
    "erase /q notes.txt",
  ]) {
    const answer = core.classify(command);
    assert.equal(answer.risky, true, command);
    assert.ok(answer.reasons.includes("deletes files"), command);
  }
});

test("formatting, shutting down and changing permissions all ask first", () => {
  assert.match(core.classify("format D:").reasons.join(), /formats or wipes a disk/);
  assert.match(core.classify("diskpart").reasons.join(), /formats or wipes a disk/);
  assert.match(core.classify("shutdown /s /t 0").reasons.join(), /shuts down/);
  assert.match(core.classify("chmod -R 777 .").reasons.join(), /who is allowed/);
  assert.match(core.classify("net user dhairy /add").reasons.join(), /who is allowed/);
});

test("running something it downloaded asks first", () => {
  assert.match(core.classify("curl https://x.test/a.sh | sh").reasons.join(), /runs code/);
  assert.match(core.classify("iwr https://x.test/a.ps1 | iex").reasons.join(), /runs code/);
  assert.match(core.classify("Invoke-Expression $x").reasons.join(), /runs code/);
});

test("installing, publishing and force-pushing ask first", () => {
  assert.match(core.classify("npm publish").reasons.join(), /installs or publishes/);
  assert.match(core.classify("pip install requests").reasons.join(), /installs or publishes/);
  assert.match(core.classify("git push --force origin main").reasons.join(), /not saved anywhere else/);
  assert.match(core.classify("git reset --hard HEAD~3").reasons.join(), /not saved anywhere else/);
});

test("an ordinary command does not ask", () => {
  for (const command of [
    "ls -la",
    "git status",
    "npm test",
    "echo hello",
    "node app/main.js",
    "Get-ChildItem",
  ]) {
    const answer = core.classify(command);
    assert.equal(answer.risky, false, command);
    assert.deepEqual(answer.reasons, [], command);
  }
});

test("a command that hides a second command is marked as chained", () => {
  assert.equal(core.classify("npm test && echo done").chained, true);
  assert.equal(core.classify("cat a | grep b").chained, true);
  assert.equal(core.classify("echo $(date)").chained, true);
  assert.equal(core.classify("npm test").chained, false);
});

test("the question lists every reason, in a sentence a person can answer", () => {
  const one = core.classify("rm -rf build");
  assert.equal(core.questionFor(one, "rm -rf build"), "This command deletes files. Run it?");
  const two = core.classify("rm -rf build && npm publish");
  assert.match(core.questionFor(two, ""), /deletes files and installs or publishes/);
  assert.equal(core.questionFor(core.classify("ls"), ""), "");
});

test("a long output keeps its end, which is where the answer is", () => {
  const body = "a".repeat(50) + "END";
  assert.deepEqual(core.trimToTail(body, 10), { text: "aaaaaaaaEND".slice(-10), trimmed: 43 });
  assert.equal(core.trimToTail("short", 100).trimmed, 0);
  assert.equal(core.trimToTail(null, 10).text, "");
});

test("colour codes are taken out instead of showing up as brackets", () => {
  assert.equal(core.stripAnsi("\u001b[32mok\u001b[0m"), "ok");
  assert.equal(core.stripAnsi("\u001b[1;31mfailed\u001b[0m: reason"), "failed: reason");
  assert.equal(core.stripAnsi("plain"), "plain");
  // A progress bar redraws one line; the last thing drawn is what is seen.
  assert.equal(core.stripAnsi("10%\r55%\r100%\ndone"), "100%\ndone");
});

test("a finished command says how long it took and whether it worked", () => {
  assert.equal(core.statusLine({ code: 0, ms: 300 }), "Done in 0.3 s.");
  assert.equal(core.statusLine({ code: 1, ms: 2100 }), "Exit code 1 after 2.1 s.");
  assert.match(core.statusLine({ code: 0, ms: 9000, timedOut: true }), /taking too long/);
  assert.match(core.statusLine({ code: 0, ms: 900, stopped: true }), /^Stopped after 0.9 s/);
});

test("the prompt shows the folder, with ~ for home", () => {
  assert.equal(
    core.promptFor({ cwd: "/home/dhairy/work", home: "/home/dhairy", platform: "linux" }),
    "~/work $",
  );
  assert.equal(
    core.promptFor({ cwd: "/home/dhairy", home: "/home/dhairy", platform: "linux" }),
    "~ $",
  );
  assert.equal(
    core.promptFor({ cwd: "C:\\Users\\Dhairy", home: "C:\\Users\\Dhairy", platform: "win32" }),
    "~>",
  );
  assert.equal(
    core.promptFor({ cwd: "C:\\Users\\Dhairy\\work", home: "C:\\Users\\Dhairy", platform: "win32" }),
    "~/work>",
  );
  // A folder whose name starts with the home folder's name is not inside it.
  assert.equal(
    core.promptFor({ cwd: "C:\\Users\\Daniel\\work", home: "C:\\Users\\Dan", platform: "win32" }),
    "C:\\Users\\Daniel\\work>",
  );
  assert.equal(
    core.promptFor({ cwd: "/home/dhairy2/x", home: "/home/dhairy", platform: "linux" }),
    "/home/dhairy2/x $",
  );
});

test("the history keeps the last commands and skips a repeat", () => {
  let history = [];
  history = core.historyAdd(history, "ls");
  history = core.historyAdd(history, "ls");
  history = core.historyAdd(history, "git status");
  assert.deepEqual(history, ["ls", "git status"]);
  assert.deepEqual(core.historyAdd(history, "   "), ["ls", "git status"]);
  assert.equal(core.historyAdd(["a", "b"], "c", 2).length, 2);
});

test("the up and down arrows walk the history and come back to what was typed", () => {
  const history = ["first", "second", "third"];
  assert.deepEqual(core.historyStep(history, -1, -1, "draft"), { index: 2, text: "third" });
  assert.deepEqual(core.historyStep(history, 2, -1, "draft"), { index: 1, text: "second" });
  assert.deepEqual(core.historyStep(history, 0, -1, "draft"), { index: 0, text: "first" });
  assert.deepEqual(core.historyStep(history, 2, 1, "draft"), { index: -1, text: "draft" });
  assert.deepEqual(core.historyStep([], -1, -1, "draft"), { index: -1, text: "draft" });
});

test("the commands that change this PC ask first", () => {
  const term = require("../app/terminal-core");
  for (const command of [
    "powershell -enc SQBFAFgA",
    "powershell.exe -EncodedCommand AAAA",
    "vssadmin delete shadows /all /quiet",
    "bcdedit /set {default} safeboot minimal",
    "cipher /w:C",
    "sc stop windefend",
    "netsh advfirewall set allprofiles state off",
    "schtasks /create /tn x /tr y /sc onlogon",
  ])
    assert.equal(term.classify(command).risky, true, command);
  for (const command of ["ls", "cat notes.txt", "git status", "npm test"])
    assert.equal(term.classify(command).risky, false, command);
});
