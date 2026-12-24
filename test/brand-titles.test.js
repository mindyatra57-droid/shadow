const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { translate } = require("../app/i18n");

test("no window title or provider title names an old brand", () => {
  const brand = require("../app/brand-data");
  const old = brand.legacyNames || [];
  const files = ["codex.js", "gemini-wire.js", "openrouter.js", "shadow.js"];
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

test("what the model is told it is, and what the approval dialog says, use the name it has now", () => {
  const brand = require("../app/brand-data");
  const source = (name) =>
    fs.readFileSync(path.join(__dirname, "..", "app", name), "utf8");
  // The on-device model used to be told it was the old app, so it could
  // answer as one.
  const vision = source("local-vision.js");
  assert.match(vision, /"You are "\s*\+\s*brand\.name/);
  assert.ok(!/You are Opensky/.test(vision));
  // The same for the instructions the other models read.
  const { tool } = require("../app/commands");
  const effect =
    tool.parameters.properties.steps.items.properties.effect.description;
  assert.ok(effect.includes(brand.name));
  for (const old of brand.legacyNames)
    assert.ok(!effect.includes(old), "the tool description still says " + old);
  // The approval dialog is the last place an old name should appear: it is
  // what the person reads before anything is sent, paid or deleted.
  const { question } = require("../app/controls/question");
  const tr = (text, values) => translate("en", text, values);
  const close = question(
    { step: { action: "close_window", text: "Notepad" }, kind: "none" },
    tr,
  );
  assert.equal(
    close.details,
    "Check for unsaved work. " + brand.name + " will not force quit.",
  );
  const shot = question(
    { step: { action: "save_screenshot" }, kind: "none" },
    tr,
  );
  assert.equal(
    shot.details,
    "Save the primary screen as a PNG in Pictures/" + brand.name + ".",
  );
});
