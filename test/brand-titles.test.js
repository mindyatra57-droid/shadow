const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("no window title or provider title names an old brand", () => {
  const brand = require("../app/brand-data");
  const old = brand.legacyNames || [];
  const files = ["codex.js", "gemini-wire.js", "openrouter.js", "jiwa.js"];
  for (const name of files) {
    const text = fs.readFileSync(path.join(__dirname, "..", "app", name), "utf8");
    for (const line of text.split("\n")) {
      if (!/X-Title|clientInfo|title:\s*"/.test(line)) continue;
      for (const gone of old)
        assert.ok(
          !new RegExp('["\']' + gone + '["\']').test(line),
          name + " still names " + gone + ": " + line.trim(),
        );
    }
  }
  const { OpenRouter } = require("../app/openrouter");
  assert.equal(OpenRouter.headers["X-Title"], brand.name);
});
