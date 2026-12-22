const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const self = require("../app/self-update");

const KEY = self.deriveKey("his own phrase", "salt-a");
const signed = (files) => ({ files, signature: self.sign(files, KEY) });

function workspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-update-"));
  const appDir = path.join(root, "app");
  fs.mkdirSync(path.join(appDir, "app"), { recursive: true });
  fs.writeFileSync(path.join(appDir, "app", "one.js"), "module.exports = 1;\n");
  fs.writeFileSync(path.join(appDir, "package.json"), '{"name":"x"}\n');
  return { root, appDir, backupDir: path.join(root, "backups") };
}

test("a good update is written and kept", async () => {
  const { appDir, backupDir } = workspace();
  const result = await self.update({
    appDir,
    backupDir,
    bundle: signed([{ path: "app/one.js", text: "module.exports = 2;\n" }]),
    version: "1.0.0",
    ownerKey: KEY,
  });
  assert.equal(result.ok, true);
  assert.equal(result.rolledBack, false);
  assert.match(fs.readFileSync(path.join(appDir, "app", "one.js"), "utf8"), /2/);
});

test("the copy just taken is never the one pruned, whatever its version sorts like", () => {
  const { appDir, backupDir } = workspace();
  fs.mkdirSync(backupDir, { recursive: true });
  // Three older copies whose names sort after "1.10.0".
  for (const name of ["1.7.0-a", "1.8.0-b", "1.9.0-c"])
    fs.mkdirSync(path.join(backupDir, name), { recursive: true });
  const made = self.snapshot({ appDir, backupDir, version: "1.10.0" });
  assert.equal(fs.existsSync(made), true, "the copy just taken was pruned");
  const left = fs.readdirSync(backupDir);
  assert.equal(left.length, self.KEEP);
  assert.equal(left.includes(path.basename(made)), true);
});

test("an update that does not parse is rolled back, and the old file is back", async () => {
  const { appDir, backupDir } = workspace();
  const before = fs.readFileSync(path.join(appDir, "app", "one.js"), "utf8");
  const result = await self.update({
    appDir,
    backupDir,
    bundle: signed([{ path: "app/one.js", text: "module.exports = {{{ ;\n" }]),
    version: "1.0.0",
    ownerKey: KEY,
  });
  assert.equal(result.ok, false);
  assert.equal(result.rolledBack, true);
  assert.equal(fs.readFileSync(path.join(appDir, "app", "one.js"), "utf8"), before);
});

test("an update that writes outside the app is refused before anything changes", async () => {
  const { appDir, backupDir } = workspace();
  await assert.rejects(
    () =>
      self.update({
        appDir,
        backupDir,
        bundle: signed([{ path: "../../etc/passwd", text: "x" }]),
        ownerKey: KEY,
      }),
    /outside the app/,
  );
  assert.equal(fs.existsSync(path.join(appDir, "app", "one.js")), true);
});

test("an empty update is refused", async () => {
  const { appDir, backupDir } = workspace();
  await assert.rejects(
    () => self.update({ appDir, backupDir, bundle: signed([]), ownerKey: KEY }),
    /no files/,
  );
});

test("only the last few copies are kept", async () => {
  const { appDir, backupDir } = workspace();
  for (let i = 0; i < 5; i++)
    await self.update({
      appDir,
      backupDir,
      bundle: signed([{ path: "app/one.js", text: "module.exports = " + i + ";\n" }]),
      version: "1.0." + i,
      ownerKey: KEY,
    });
  const kept = fs.readdirSync(backupDir);
  assert.ok(kept.length <= self.KEEP, "kept " + kept.length);
});

test("a copy without the owner key refuses to update itself", async () => {
  const { appDir, backupDir } = workspace();
  const before = fs.readFileSync(path.join(appDir, "app", "one.js"), "utf8");
  const result = await self.update({
    appDir,
    backupDir,
    bundle: { files: [{ path: "app/one.js", text: "module.exports = 2;\n" }] },
  });
  assert.equal(result.ok, false);
  assert.equal(result.ownerOnly, true);
  assert.equal(result.written.length, 0);
  assert.equal(fs.readFileSync(path.join(appDir, "app", "one.js"), "utf8"), before);
});

test("a bundle signed with another key is refused, and nothing is written", async () => {
  const { appDir, backupDir } = workspace();
  const mine = self.deriveKey("his own phrase", "salt-a");
  const theirs = self.deriveKey("someone else's phrase", "salt-b");
  const files = [{ path: "app/one.js", text: "module.exports = 3;\n" }];
  const result = await self.update({
    appDir,
    backupDir,
    bundle: { files, signature: self.sign(files, theirs) },
    ownerKey: mine,
  });
  assert.equal(result.ok, false);
  assert.equal(result.ownerOnly, true);
  assert.match(fs.readFileSync(path.join(appDir, "app", "one.js"), "utf8"), /1/);
});

test("a bundle changed after signing is refused", async () => {
  const { appDir, backupDir } = workspace();
  const key = self.deriveKey("his own phrase", "salt-a");
  const files = [{ path: "app/one.js", text: "module.exports = 3;\n" }];
  const signature = self.sign(files, key);
  const result = await self.update({
    appDir,
    backupDir,
    bundle: { files: [{ path: "app/one.js", text: "module.exports = 4;\n" }], signature },
    ownerKey: key,
  });
  assert.equal(result.ok, false);
  assert.equal(result.ownerOnly, true);
});

test("his own signed bundle goes in", async () => {
  const { appDir, backupDir } = workspace();
  const key = self.deriveKey("his own phrase", "salt-a");
  const files = [{ path: "app/one.js", text: "module.exports = 5;\n" }];
  const result = await self.update({
    appDir,
    backupDir,
    bundle: { files, signature: self.sign(files, key) },
    ownerKey: key,
  });
  assert.equal(result.ok, true);
  assert.match(fs.readFileSync(path.join(appDir, "app", "one.js"), "utf8"), /5/);
});
