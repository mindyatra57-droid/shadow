const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const rollback = require("../app/rollback");

// The manifest a release carries, for the bytes a test pretends to download.
function manifestFor(bytes, version = "0.6.5") {
  const sha = require("node:crypto")
    .createHash("sha512")
    .update(bytes)
    .digest("base64");
  const name = rollback.setupName("win32", version);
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
    rollback.installerUrl("mindyatra57-droid/shadow", "0.6.5", "win32", "x64"),
    "https://github.com/mindyatra57-droid/shadow/releases/download/v0.6.5/Shadow-0.6.5-win-x64-Setup.exe",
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
    platform: "win32",
    arch: "x64",
    download: async () => ({ ok: false, status: 404 }),
  });
  assert.equal(answer.ok, false);
  assert.equal(answer.reason, "download_failed");
  assert.match(answer.line, /v0\.6\.5\/Shadow-0\.6\.5-win-x64-Setup\.exe/);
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
    platform: "win32",
    arch: "x64",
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
    "https://github.com/mindyatra57-droid/shadow/releases/download/v0.6.5/Shadow-0.6.5-win-x64-Setup.exe",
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
  const kept = rollback.installerPath(dir, "0.6.5", "win32", "x64");
  fs.mkdirSync(path.dirname(kept), { recursive: true });
  fs.writeFileSync(kept, "installer");
  let tried = false;
  const answer = await rollback.prepare({
    userData: dir,
    repo: "mindyatra57-droid/shadow",
    current: "0.7.0",
    platform: "win32",
    arch: "x64",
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
  assert.equal(
    rollback.keep(dir, "0.7.0", downloaded, "win32", "x64"),
    rollback.installerPath(dir, "0.7.0", "win32", "x64"),
  );
  // The updater's own copy goes away; the kept one is what a rollback uses.
  fs.rmSync(downloaded);
  rollback.record(dir, "0.7.0", 1);
  rollback.record(dir, "0.8.0", 2);
  const answer = await rollback.prepare({
    userData: dir,
    repo: "mindyatra57-droid/shadow",
    current: "0.8.0",
    platform: "win32",
    arch: "x64",
    download: async () => {
      throw Error("no network");
    },
    request: manifestFor("installer bytes", "0.7.0"),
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

test("the installer name is the one the release manifest carries", () => {
  const brand = require("../app/brand-data");
  // The versioned asset, because that is the name the manifest files the hash
  // under. The plain "Shadow-Windows-Setup.exe" copy the release also carries
  // is not in the manifest, so a rollback asking for it could never be checked.
  assert.equal(
    rollback.installerUrl("owner/repo", "1.0.0", "win32", "x64"),
    "https://github.com/owner/repo/releases/download/v1.0.0/" +
      brand.name +
      "-1.0.0-win-x64-Setup.exe",
  );
  // macOS must not be handed a Windows installer, and a renamed build must not
  // ask for the old name.
  assert.equal(
    rollback.installerUrl("owner/repo", "1.0.0", "darwin", "arm64"),
    "https://github.com/owner/repo/releases/download/v1.0.0/" +
      brand.name +
      "-1.0.0-mac-arm64.dmg",
  );
  assert.match(
    rollback.installerPath("/tmp/x", "1.0.0", "win32", "x64"),
    /1\.0\.0-win-x64-Setup\.exe$/,
  );
  assert.match(
    rollback.installerPath("/tmp/x", "1.0.0", "darwin", "arm64"),
    /1\.0\.0-mac-arm64\.dmg$/,
  );
});

test("the published manifest really carries a hash under the name a rollback asks for", () => {
  // The v1.5.1 manifest exactly as GitHub serves it, so a future change to the
  // asset name cannot quietly make every rollback refuse.
  const published =
    "version: 1.5.1\nfiles:\n - url: Shadow-1.5.1-win-x64-Setup.exe\n   sha512: x4Fspg/MkqCG3L4kigYvIyJErPuXdZzvhX1h3Z1OGF3l7PgO68oMZTrrlGEDjb5sDdVzqRhbgES5k8qrhLB6Lg==\n   size: 133928056\npath: Shadow-1.5.1-win-x64-Setup.exe\nsha512: x4Fspg/MkqCG3L4kigYvIyJErPuXdZzvhX1h3Z1OGF3l7PgO68oMZTrrlGEDjb5sDdVzqRhbgES5k8qrhLB6Lg==\n";
  assert.equal(
    rollback.hashFromManifest(published, rollback.setupName("win32", "1.5.1", "x64")),
    "x4Fspg/MkqCG3L4kigYvIyJErPuXdZzvhX1h3Z1OGF3l7PgO68oMZTrrlGEDjb5sDdVzqRhbgES5k8qrhLB6Lg==",
  );
  // And the plain copy the release carries for people to download by hand is
  // not in it, which is why the rollback cannot ask for that name.
  assert.equal(rollback.hashFromManifest(published, "Shadow-Windows-Setup.exe"), "");
});

test("a rollback installer is checked against the hash the release carries", async () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const crypto = require("node:crypto");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-rollback-hash-"));
  // The manifest for the version being rolled back to, which is what its
  // hashes are filed under.
  const name = rollback.setupName("win32", "0.9.0", "x64");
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
  const fine = await rollback.prepare({ userData: dir, repo: "o/r", current: "1.0.0", target: "0.9.0", platform: "win32", arch: "x64", download, request });
  assert.equal(fine.ok, true, fine.line);
  assert.equal(fs.existsSync(fine.path), true);

  // The same file, changed on disk: caught, and removed.
  fs.writeFileSync(fine.path, Buffer.from("something else entirely"));
  const changed = await rollback.prepare({ userData: dir, repo: "o/r", current: "1.0.0", target: "0.9.0", platform: "win32", arch: "x64", download, request });
  assert.equal(changed.ok, false);
  assert.equal(changed.reason, "tampered");
  assert.equal(fs.existsSync(fine.path), false);

  // A release with no hash for this file: refused, and nothing left behind.
  const noHash = async () => ({ ok: true, text: async () => "files:\n  - url: other.exe\n    sha512: AAA==\n" });
  const refused = await rollback.prepare({ userData: dir, repo: "o/r", current: "1.0.0", target: "0.9.0", platform: "win32", arch: "x64", download, request: noHash });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, "unverified");
  // The old check fell back to a path that could never exist, so it passed
  // whatever the code did. It asks about the file a rollback would keep now.
  assert.equal(refused.path, undefined);
  assert.equal(
    fs.existsSync(rollback.installerPath(dir, "0.9.0", "win32", "x64")),
    false,
    "a refused installer must not be left on disk",
  );

  // Wrong bytes from the network: deleted, not offered.
  const badDownload = async (url, dest) => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, Buffer.from("not the file"));
    return { ok: true, path: dest, bytes: 11 };
  };
  const wrong = await rollback.prepare({ userData: dir, repo: "o/r", current: "1.0.0", target: "0.9.0", platform: "win32", arch: "x64", download: badDownload, request });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.reason, "tampered");
  assert.equal(
    fs.existsSync(rollback.installerPath(dir, "0.9.0", "win32", "x64")),
    false,
    "wrong bytes must not be left on disk",
  );
});
