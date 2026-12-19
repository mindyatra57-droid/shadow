const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { serve, resolve } = require("../app/serve");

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
    assert.equal(await page.text(), "<h1>Shadow site</h1>");
    assert.match(page.headers.get("content-type"), /text\/html/);
    const script = await fetch(server.url + "app.js");
    assert.match(script.headers.get("content-type"), /javascript/);
    const nested = await fetch(server.url + "nested/page.html");
    assert.equal(await nested.text(), "<p>nested</p>");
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
