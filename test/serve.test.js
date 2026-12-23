const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const { serve, resolve, closeAll, zipFolder, buildZip, snapshot, withLiveScript } = require("../app/serve");

function site() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-site-"));
  fs.writeFileSync(path.join(dir, "index.html"), "<h1>Shadow site</h1>");
  fs.writeFileSync(path.join(dir, "app.js"), "console.log(1)");
  fs.mkdirSync(path.join(dir, "nested"));
  fs.writeFileSync(path.join(dir, "nested", "page.html"), "<p>nested</p>");
  return dir;
}

test("a folder is served on this machine, with its index page", async () => {
  const folder = site();
  const server = await serve(folder);
  try {
    assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    const page = await fetch(server.url);
    assert.equal(page.status, 200);
    // The page carries the reload listener, so an edit shows up by itself.
    const body = await page.text();
    assert.match(body, /^<h1>Shadow site<\/h1>/);
    assert.match(body, /__shadow\/live/);
    assert.match(page.headers.get("content-type"), /text\/html/);
    const script = await fetch(server.url + "app.js");
    assert.match(script.headers.get("content-type"), /javascript/);
    const nested = await fetch(server.url + "nested/page.html");
    assert.match(await nested.text(), /^<p>nested<\/p>/);
  } finally {
    await server.close();
  }
});

test("a missing file is a 404, not a crash", async () => {
  const server = await serve(site());
  try {
    const answer = await fetch(server.url + "nope.html");
    assert.equal(answer.status, 404);
  } finally {
    await server.close();
  }
});

test("nothing outside the folder can be reached", async () => {
  const folder = site();
  const root = path.resolve(folder);
  for (const attempt of [
    "/../etc/passwd",
    "/%2e%2e/%2e%2e/etc/passwd",
    "/nested/../../../../etc/passwd",
  ]) {
    const target = resolve(folder, attempt);
    if (target !== null)
      assert.ok(
        target === root || target.startsWith(root + path.sep),
        "stays inside the folder: " + attempt,
      );
  }
  assert.ok(resolve(folder, "/index.html"));
  const server = await serve(folder);
  try {
    const answer = await fetch(server.url + "..%2f..%2fetc%2fpasswd");
    assert.ok(answer.status === 403 || answer.status === 404);
  } finally {
    await server.close();
  }
});

test("a folder that is not there is refused before a port is taken", () => {
  assert.throws(() => serve(path.join(os.tmpdir(), "shadow-no-such-folder")), /no folder/);
});

test("the same page answers on the WiFi, so his phone can open it", async () => {
  const server = await serve(site());
  try {
    // His PC keeps the loopback address it always had.
    assert.equal(server.urls[0], server.url);
    assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    assert.ok(Array.isArray(server.lanUrls));
    if (server.phone) {
      assert.match(server.phone, /^http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/$/);
      const answer = await fetch(server.phone);
      assert.equal(answer.status, 200);
    }
  } finally {
    await server.close();
  }
});

test("quitting closes every page the app opened", async () => {
  const first = await serve(site());
  const second = await serve(site());
  const closed = await closeAll();
  assert.ok(closed >= 2);
  await assert.rejects(fetch(first.url));
  await assert.rejects(fetch(second.url));
});

test("an edited file reaches the page without a refresh", async () => {
  const folder = site();
  const server = await serve(folder);
  const reading = await fetch(server.url + "__shadow/live");
  assert.match(reading.headers.get("content-type"), /text\/event-stream/);
  const reader = reading.body.getReader();
  try {
    // The opening comment arrives first, so the listener is known to be on.
    await reader.read();
    fs.writeFileSync(path.join(folder, "index.html"), "<h1>changed under him</h1>");
    const chunk = () =>
      Promise.race([
        reader.read(),
        new Promise((done) => setTimeout(() => done({ value: null, done: false }), 500)),
      ]);
    let seen = "";
    for (let tries = 0; tries < 12 && !seen.includes("reload"); tries++) {
      const { value } = await chunk();
      if (value) seen += Buffer.from(value).toString("utf8");
    }
    assert.match(seen, /reload/);
  } finally {
    reader.cancel().catch(() => {});
    await server.close();
  }
});

// A zip read back the way another program reads it: the central directory,
// then each entry, deflated or stored.
function readZip(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end > 0, "a zip has an end record");
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    assert.equal(buffer.readUInt32LE(at), 0x02014b50);
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extraLength = buffer.readUInt16LE(at + 30);
    const commentLength = buffer.readUInt16LE(at + 32);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString("utf8", at + 46, at + 46 + nameLength);
    const start =
      local +
      30 +
      buffer.readUInt16LE(local + 26) +
      buffer.readUInt16LE(local + 28);
    const body = buffer.subarray(start, start + size);
    files[name] = method === 8 ? zlib.inflateRawSync(body) : body;
    at += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

test("one folder becomes a zip that any program can open", async () => {
  const folder = site();
  const target = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), "shadow-zip-")),
    "site.zip",
  );
  const report = await zipFolder(folder, target);
  assert.equal(report.files, 3);
  assert.deepEqual(report.skipped, []);
  assert.ok(report.bytes > 0);
  const files = readZip(fs.readFileSync(target));
  assert.deepEqual(Object.keys(files).sort(), [
    "app.js",
    "index.html",
    "nested/page.html",
  ]);
  assert.equal(files["index.html"].toString(), "<h1>Shadow site</h1>");
  assert.equal(files["nested/page.html"].toString(), "<p>nested</p>");
});

test("a file that is open in another program is left out and named", async () => {
  if (process.platform === "win32" || process.getuid?.() === 0) return;
  const folder = site();
  const locked = path.join(folder, "locked.txt");
  fs.writeFileSync(locked, "open in another program");
  fs.chmodSync(locked, 0o000);
  const target = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), "shadow-zip-")),
    "site.zip",
  );
  try {
    const report = await zipFolder(folder, target);
    assert.deepEqual(report.skipped.map((one) => one.name), ["locked.txt"]);
    assert.equal(report.files, 3);
    const files = readZip(fs.readFileSync(target));
    assert.equal(Object.hasOwn(files, "locked.txt"), false);
  } finally {
    fs.chmodSync(locked, 0o644);
  }
});

test("a file dated outside what zip can hold does not stop the zip", async (t) => {
  const folder = site();
  const target = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), "shadow-zip-")),
    "site.zip",
  );
  const cases = [new Date(1971, 5, 1, 12, 0, 0), new Date(2200, 0, 2, 3, 4, 6)];
  for (const when of cases) {
    try {
      fs.utimesSync(path.join(folder, "app.js"), when, when);
    } catch {
      // Reported as a skip, not as a pass: this test proved nothing here.
      t.skip("this filesystem keeps its own file times");
      return;
    }
    if (fs.statSync(path.join(folder, "app.js")).mtime.getFullYear() !== when.getFullYear()) {
      t.skip("this filesystem clamped the date to its own range");
      return;
    }
    const report = await zipFolder(folder, target);
    assert.equal(report.files, 3);
    const files = readZip(fs.readFileSync(target));
    assert.equal(Object.keys(files).length, 3);
    assert.equal(files["app.js"].toString(), "console.log(1)");
  }
});

test("a page with a letter that lowercases to two still gets the listener inside the body", () => {
  const page = withLiveScript(
    Buffer.from("<html><body><p>\u0130stanbul</p></body></html>"),
  );
  const text = page.toString();
  assert.match(text, /<\/p><script>/);
  assert.match(text, /<\/script><\/body><\/html>$/);
});

test("a folder too big for a plain zip is refused in words", () => {
  const many = Array.from({ length: 0x10000 }, (_, i) => ({
    name: "f" + i,
    data: Buffer.from("x"),
    at: new Date(),
  }));
  assert.throws(() => buildZip(many), /holds 65,536 files/);
  const heavy = [{ name: "big.bin", data: { length: 5e9 }, at: new Date() }];
  assert.throws(() => buildZip(heavy), /can hold 4 GB/);
});

test("a folder that cannot be written says so in words, not an error code", async () => {
  const folder = site();
  await assert.rejects(
    zipFolder(folder, path.join(folder, "missing-parent", "\u0000bad.zip")),
    (error) => /could not write the zip/i.test(error.message),
  );
});

test("a folder that is not there, or no place to put the zip, is refused first", async () => {
  await assert.rejects(
    zipFolder(path.join(os.tmpdir(), "shadow-no-such-folder"), "/tmp/x.zip"),
    /no folder/,
  );
  await assert.rejects(zipFolder(site(), ""), /zip go/);
});

test("what changed in the folder is what the watcher notices", () => {
  const folder = site();
  const before = snapshot(folder);
  fs.writeFileSync(path.join(folder, "index.html"), "<h1>Shadow site</h1> more");
  assert.notEqual(snapshot(folder), before);
  fs.writeFileSync(path.join(folder, "new.html"), "<p>new</p>");
  assert.match(snapshot(folder), /new\.html/);
});

test("the reload listener goes inside the page, before it ends", () => {
  const page = withLiveScript(Buffer.from("<html><body><h1>hi</h1></body></html>"));
  const text = page.toString();
  assert.match(text, /<h1>hi<\/h1><script>/);
  assert.match(text, /<\/script><\/body><\/html>$/);
});
