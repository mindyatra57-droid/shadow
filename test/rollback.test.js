const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const rollback = require("../app/rollback");

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "shadow-rollback-"));

test("the version before the running one is the rollback target", () => {
  const dir = temp();
  rollback.record(dir, "0.6.5", 1);
  rollback.record(dir, "0.7.0", 2);
  assert.equal(rollback.previous(dir, "0.7.0"), "0.6.5");
});

test("the first version on a PC has nothing to go back to", () => {
  const dir = temp();
  rollback.record(dir, "0.6.5", 1);
  assert.equal(rollback.previous(dir, "0.6.5"), null);
  assert.equal(rollback.previous(temp(), "0.6.5"), null);
});

test("the same version twice in a row is one entry", () => {
  const dir = temp();
  rollback.record(dir, "0.6.5", 1);
  rollback.record(dir, "0.6.5", 2);
  rollback.record(dir, "0.7.0", 3);
  assert.deepEqual(
    rollback.read(dir).map((e) => e.version),
    ["0.6.5", "0.7.0"],
  );
});

test("the installer link is the release asset for that version", () => {
  assert.equal(
    rollback.installerUrl("mindyatra57-droid/shadow", "0.6.5"),
    "https://github.com/mindyatra57-droid/shadow/releases/download/v0.6.5/Shadow-Windows-Setup.exe",
  );
});

test("a missing release says so with the link, and runs nothing", async () => {
  const dir = temp();
  rollback.record(dir, "0.6.5", 1);
  rollback.record(dir, "0.7.0", 2);
  const answer = await rollback.prepare({
    userData: dir,
    repo: "mindyatra57-droid/shadow",
    current: "0.7.0",
    download: async () => ({ ok: false, status: 404 }),
  });
  assert.equal(answer.ok, false);
  assert.equal(answer.reason, "download_failed");
  assert.match(answer.line, /v0\.6\.5\/Shadow-Windows-Setup\.exe/);
});

test("a downloaded installer is handed back, never run", async () => {
  const dir = temp();
  rollback.record(dir, "0.6.5", 1);
  rollback.record(dir, "0.7.0", 2);
  const asked = [];
  const answer = await rollback.prepare({
    userData: dir,
    repo: "mindyatra57-droid/shadow",
    current: "0.7.0",
    download: async (url, dest) => {
      asked.push(url);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, "installer");
      return { ok: true, path: dest, bytes: 9 };
    },
  });
  assert.equal(answer.ok, true);
  assert.equal(answer.version, "0.6.5");
  assert.deepEqual(asked, [
    "https://github.com/mindyatra57-droid/shadow/releases/download/v0.6.5/Shadow-Windows-Setup.exe",
  ]);
  assert.equal(fs.readFileSync(answer.path, "utf8"), "installer");
  assert.match(answer.line, /roll back now/);
});

test("no earlier version means no download at all", async () => {
  const dir = temp();
  rollback.record(dir, "0.7.0", 1);
  let tried = false;
  const answer = await rollback.prepare({
    userData: dir,
    repo: "mindyatra57-droid/shadow",
    current: "0.7.0",
    download: async () => {
      tried = true;
      return { ok: true };
    },
  });
  assert.equal(answer.ok, false);
  assert.equal(answer.reason, "no_previous");
  assert.equal(tried, false);
});
