const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const rollback = require("../app/rollback");

// The manifest a release carries, for the bytes a test pretends to download.
function manifestFor(bytes) {
  const sha = require("node:crypto")
    .createHash("sha512")
    .update(bytes)
    .digest("base64");
  const name = rollback.setupName("win32");
  return async () => ({
    ok: true,
    text: async () => "version: x\nfiles:\n  - url: " + name + "\n    sha512: " + sha + "\n",
  });
}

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
    request: manifestFor("installer"),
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

test("a rollback uses the installer already on this PC, without GitHub", async () => {
  const dir = temp();
  rollback.record(dir, "0.6.5", 1);
  rollback.record(dir, "0.7.0", 2);
  const kept = rollback.installerPath(dir, "0.6.5");
  fs.mkdirSync(path.dirname(kept), { recursive: true });
  fs.writeFileSync(kept, "installer");
  let tried = false;
  const answer = await rollback.prepare({
    userData: dir,
    repo: "mindyatra57-droid/shadow",
    current: "0.7.0",
    download: async () => {
      tried = true;
      return { ok: true };
    },
    request: manifestFor("installer"),
  });
  assert.equal(tried, false, "the network is not asked for a file we have");
  assert.equal(answer.ok, true);
  assert.equal(answer.cached, true);
  assert.equal(answer.path, kept);
  assert.match(answer.line, /roll back now/);
});

test("the installer an update downloaded is kept for the rollback after it", async () => {
  const dir = temp();
  const downloaded = path.join(dir, "pending", "Shadow-0.7.0-win-x64-Setup.exe");
  fs.mkdirSync(path.dirname(downloaded), { recursive: true });
  fs.writeFileSync(downloaded, "installer bytes");
  assert.equal(rollback.keep(dir, "0.7.0", downloaded), rollback.installerPath(dir, "0.7.0"));
  // The updater's own copy goes away; the kept one is what a rollback uses.
  fs.rmSync(downloaded);
  rollback.record(dir, "0.7.0", 1);
  rollback.record(dir, "0.8.0", 2);
  const answer = await rollback.prepare({
    userData: dir,
    repo: "mindyatra57-droid/shadow",
    current: "0.8.0",
    download: async () => {
      throw Error("no network");
    },
    request: manifestFor("installer bytes"),
  });
  assert.equal(answer.ok, true);
  assert.equal(answer.version, "0.7.0");
  assert.equal(fs.readFileSync(answer.path, "utf8"), "installer bytes");
});

test("a slow installer says how far it has got, and a short one is thrown away", async (t) => {
  const dir = temp();
  const dest = path.join(dir, "rollback", "Shadow-0.6.5-Setup.exe");
  const real = globalThis.fetch;
  t.after(() => (globalThis.fetch = real));
  const answer = (chunks, total) => {
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        start(controller) {
          for (const part of chunks) controller.enqueue(encoder.encode(part));
          controller.close();
        },
      }),
      { headers: total === undefined ? {} : { "content-length": String(total) } },
    );
  };

  const seen = [];
  globalThis.fetch = async () => answer(["abc", "def"], 6);
  const got = await rollback.fetchInstaller("https://example.test/x", dest, (p, bytes, total) =>
    seen.push([p, bytes, total]),
  );
  assert.equal(got.ok, true);
  assert.equal(got.bytes, 6);
  assert.equal(fs.readFileSync(dest, "utf8"), "abcdef");
  assert.deepEqual(seen, [
    [50, 3, 6],
    [100, 6, 6],
  ]);

  // A connection that ends early must not leave a half installer behind.
  const short = path.join(dir, "rollback", "Shadow-0.6.4-Setup.exe");
  globalThis.fetch = async () => answer(["abc"], 10);
  const cut = await rollback.fetchInstaller("https://example.test/y", short);
  assert.equal(cut.ok, false);
  assert.equal(cut.reason, "incomplete");
  assert.equal(fs.existsSync(short), false);
  assert.equal(fs.existsSync(short + ".part"), false);
});

test("the installer name follows the brand and the platform, not a literal", () => {
  const brand = require("../app/brand-data");
  // Windows keeps the plain name this app already publishes.
  assert.equal(
    rollback.installerUrl("owner/repo", "1.0.0", "win32"),
    "https://github.com/owner/repo/releases/download/v1.0.0/" + brand.name + "-Windows-Setup.exe",
  );
  // macOS must not be handed a Windows installer, and a renamed build must not
  // ask for the old name.
  assert.equal(
    rollback.installerUrl("owner/repo", "1.0.0", "darwin"),
    "https://github.com/owner/repo/releases/download/v1.0.0/" + brand.name + "-Mac-AppleSilicon.dmg",
  );
  assert.match(rollback.installerPath("/tmp/x", "1.0.0", "win32"), /1\.0\.0-Windows-Setup\.exe$/);
  assert.match(rollback.installerPath("/tmp/x", "1.0.0", "darwin"), /1\.0\.0-Mac-AppleSilicon\.dmg$/);
});

test("a rollback installer is checked against the hash the release carries", async () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const crypto = require("node:crypto");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-rollback-hash-"));
  const name = rollback.setupName("win32");
  const good = Buffer.from("an installer, pretend");
  const sha = crypto.createHash("sha512").update(good).digest("base64");
  const manifest =
    "version: 1.0.0\nfiles:\n  - url: " + name + "\n    sha512: " + sha + "\npath: " + name + "\n";

  const request = async () => ({ ok: true, text: async () => manifest });
  const download = async (url, dest) => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, good);
    return { ok: true, path: dest, bytes: good.length };
  };

  // Recorded as a version this PC has run, so there is something to go back to.
  rollback.record(dir, "0.9.0");
  rollback.record(dir, "1.0.0");
  const fine = await rollback.prepare({ userData: dir, repo: "o/r", current: "1.0.0", target: "0.9.0", download, request });
  assert.equal(fine.ok, true, fine.line);
  assert.equal(fs.existsSync(fine.path), true);

  // The same file, changed on disk: caught, and removed.
  fs.writeFileSync(fine.path, Buffer.from("something else entirely"));
  const changed = await rollback.prepare({ userData: dir, repo: "o/r", current: "1.0.0", target: "0.9.0", download, request });
  assert.equal(changed.ok, false);
  assert.equal(changed.reason, "tampered");
  assert.equal(fs.existsSync(fine.path), false);

  // A release with no hash for this file: refused, and nothing left behind.
  const noHash = async () => ({ ok: true, text: async () => "files:\n  - url: other.exe\n    sha512: AAA==\n" });
  const refused = await rollback.prepare({ userData: dir, repo: "o/r", current: "1.0.0", target: "0.9.0", download, request: noHash });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, "unverified");
  assert.equal(fs.existsSync(refused.path || path.join(dir, "nothing")), false);

  // Wrong bytes from the network: deleted, not offered.
  const badDownload = async (url, dest) => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, Buffer.from("not the file"));
    return { ok: true, path: dest, bytes: 11 };
  };
  const wrong = await rollback.prepare({ userData: dir, repo: "o/r", current: "1.0.0", target: "0.9.0", download: badDownload, request });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.reason, "tampered");
});
