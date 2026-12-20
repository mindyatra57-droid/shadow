const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const self = require("../app/self-update");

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
    bundle: { files: [{ path: "app/one.js", text: "module.exports = 2;\n" }] },
    version: "1.0.0",
  });
  assert.equal(result.ok, true);
  assert.equal(result.rolledBack, false);
  assert.match(fs.readFileSync(path.join(appDir, "app", "one.js"), "utf8"), /2/);
});

test("an update that does not parse is rolled back, and the old file is back", async () => {
  const { appDir, backupDir } = workspace();
  const before = fs.readFileSync(path.join(appDir, "app", "one.js"), "utf8");
  const result = await self.update({
    appDir,
    backupDir,
    bundle: { files: [{ path: "app/one.js", text: "module.exports = {{{ ;\n" }] },
    version: "1.0.0",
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
        bundle: { files: [{ path: "../../etc/passwd", text: "x" }] },
      }),
    /outside the app/,
  );
  assert.equal(fs.existsSync(path.join(appDir, "app", "one.js")), true);
});

test("an empty update is refused", async () => {
  const { appDir, backupDir } = workspace();
  await assert.rejects(() => self.update({ appDir, backupDir, bundle: { files: [] } }), /no files/);
});

test("only the last few copies are kept", async () => {
  const { appDir, backupDir } = workspace();
  for (let i = 0; i < 5; i++)
    await self.update({
      appDir,
      backupDir,
      bundle: { files: [{ path: "app/one.js", text: "module.exports = " + i + ";\n" }] },
      version: "1.0." + i,
    });
  const kept = fs.readdirSync(backupDir);
  assert.ok(kept.length <= self.KEEP, "kept " + kept.length);
});
