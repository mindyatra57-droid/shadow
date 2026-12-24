// The name is the first thing anyone sees. These tests keep the old one from
// coming back into a native window, a notification, a dialog or a file name,
// and keep the wake word from being listed as a name and ignored at the same
// time.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

const json = JSON.parse(read("brand.json"));
const brand = require("../app/brand-data");
const wake = JSON.parse(read("app/wake.json"));
const { Listener } = require("../app/wake");
const { TaskFiles } = require("../app/task-files");
require("../app/i18n").setBrandName(null);

// The names this app was renamed from, as brand.json records them.
const oldNames = (json.legacyNames || []).filter(Boolean);

// Files that put words in front of him with no page to rewrite them: the tray,
// a Windows notification, a native dialog, a saved file name, a network
// identity. login.js keeps the original marker on purpose: it is what finds and
// removes an autostart entry written by an older install.
const native = [
  "app/main.js",
  "app/presence.js",
  "app/task-files.js",
  "app/updates.js",
  "app/setup-window.js",
  "app/notes.js",
];

// String literals only. A comment may name the original, a string may not -
// unless it goes through tr()/translate(), which puts the current name in at
// runtime in every language.
function literals(text) {
  const code = text
    .split("\n")
    .map((line) => line.replace(/(^|[^:"'`\\])\/\/.*$/, "$1"))
    .join("\n");
  const out = [];
  for (const match of code.matchAll(
    /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|`([^`\\]*(?:\\.[^`\\]*)*)`/g,
  )) {
    const before = code
      .slice(Math.max(0, match.index - 60), match.index)
      .replace(/\s+$/, "");
    if (
      /(?:^|[^\w.$])(?:tr|translate)\($|this\.tr\($|(?:^|[^\w.$])say\($/.test(before)
    )
      continue;
    out.push(match[1] ?? match[2] ?? match[3] ?? "");
  }
  return out;
}

test("the app reads its name, appId and author from brand.json", () => {
  assert.equal(brand.name, json.name);
  assert.equal(brand.appId, json.appId);
  assert.equal(brand.author, json.author);
  assert.ok(brand.name, "brand.json has a name");
});

test("no native string still carries the old name", () => {
  for (const file of native) {
    for (const literal of literals(read(file))) {
      for (const name of oldNames)
        assert.ok(
          !literal.includes(name),
          file + ' still shows the old name "' + name + '": ' + literal,
        );
    }
  }
});

test("a saved screenshot carries the app's name, not the old one", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-name-"));
  const files = new TaskFiles((kind) => path.join(dir, kind));
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const saved = await files.save(png, "pictures", new AbortController().signal);
  assert.ok(
    saved.startsWith(brand.name + "-"),
    "saved as " + saved + ", which does not start with " + brand.name,
  );
  for (const name of oldNames)
    assert.ok(!saved.includes(name), "saved as " + saved);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a wake name is never also on the ignore list", () => {
  const names = json.wake.names || [];
  const ignore = json.wake.ignore || [];
  assert.deepEqual(
    names.filter((name) => ignore.includes(name)),
    [],
    "brand.json lists a name it also tells the recogniser to ignore",
  );
  // The generated file says what brand.json says, so the two cannot drift.
  assert.deepEqual(wake.ignore, ignore);
});

test("every wake name can actually wake it", () => {
  for (const phrase of wake.wake) {
    const bare = new Listener();
    assert.equal(
      bare.hear(phrase, 1, true, 1),
      "wake",
      '"' + phrase + '" is listed as a name but never wakes it',
    );
    const greeted = new Listener();
    assert.equal(
      greeted.hear("hey " + phrase, 1, true, 1),
      "wake",
      '"hey ' + phrase + '" never wakes it',
    );
  }
});

test("a name the ignore list holds still does not wake it", () => {
  for (const word of wake.ignore) {
    const s = new Listener();
    assert.equal(s.hear(word, 1, true, 1), undefined, word);
  }
});

test("no native string hardcodes the name it happens to have today", () => {
  for (const file of native) {
    for (const literal of literals(read(file)))
      assert.ok(
        !literal.includes(brand.name),
        file + " spells the name instead of reading brand.json: " + literal,
      );
  }
});

test("a rename reaches the strings that spell today's name", () => {
  const i18n = require("../app/i18n");
  i18n.setBrandName("Ninja");
  i18n.setLegacyNames([...(json.legacyNames || []), brand.name]);
  assert.equal(
    i18n.translate("en", brand.name + " closes so it can replace its files."),
    "Ninja closes so it can replace its files.",
  );
  i18n.setBrandName(null);
  i18n.setLegacyNames(json.legacyNames);
});

// Pages that write their words after loading cannot be renamed by the one pass
// over the document, so their strings have to go through say().
const rendered = ["app/pulse.js", "app/shadow-view.js"];

test("a card or button written after load carries the current name", () => {
  for (const file of rendered) {
    for (const literal of literals(read(file))) {
      for (const name of oldNames)
        assert.ok(
          !literal.includes(name),
          file + ' writes the old name "' + name + '" without say(): ' + literal,
        );
    }
  }
});

test("the icon brand.json names is a file that exists", () => {
  assert.ok(
    fs.existsSync(path.join(root, json.icon)),
    "brand.json names " + json.icon + ", which is not there",
  );
});

test("his own words are marked so they are never renamed", () => {
  const areas = [
    ["app/pulse.html", "event"],
    ["app/bar.html", "words"],
    ["app/shadow.html", "hint"],
    ["app/shadow.html", "taskFile"],
    ["app/shadow.html", "feed"],
    ["app/shadow.html", "toast"],
    ["app/shadow.html", "latest"],
  ];
  for (const [file, id] of areas) {
    const tag = new RegExp('<(\\w+)[^>]*id="' + id + '"[^>]*>').exec(read(file));
    assert.ok(tag, file + " has no #" + id);
    assert.ok(
      tag[0].includes("data-brand-keep"),
      file + " #" + id + " shows his own words and would be renamed",
    );
  }
});
