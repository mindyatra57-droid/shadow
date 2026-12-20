const test = require("node:test");
const assert = require("node:assert/strict");

const core = require("../app/explorer-core");

test("a folder, a picture, a program and a file with no suffix are told apart", () => {
  assert.equal(core.kindOf("Documents", true), "folder");
  assert.equal(core.kindOf("holiday.PNG"), "image");
  assert.equal(core.kindOf("main.js"), "code");
  assert.equal(core.kindOf("setup.exe"), "program");
  assert.equal(core.kindOf("notes.pdf"), "document");
  assert.equal(core.kindOf("archive.tar.gz"), "archive");
  assert.equal(core.kindOf("README"), "other");
  // A dotfile is not an extension.
  assert.equal(core.kindOf(".env"), "other");
});

test("the badge says what a row is in four letters or fewer", () => {
  assert.equal(core.badgeOf("Documents", true), "DIR");
  assert.equal(core.badgeOf("photo.jpeg"), "JPEG");
  assert.equal(core.badgeOf("photo.png"), "PNG");
  assert.equal(core.badgeOf("README"), "FILE");
});

test("a size reads the way a person says it", () => {
  assert.equal(core.humanSize(0), "0 B");
  assert.equal(core.humanSize(999), "999 B");
  assert.equal(core.humanSize(1024), "1.0 KB");
  assert.equal(core.humanSize(1536), "1.5 KB");
  assert.equal(core.humanSize(5 * 1024 * 1024), "5.0 MB");
  assert.equal(core.humanSize(-1), "");
  assert.equal(core.humanSize("nonsense"), "");
});

test("a time reads as today, yesterday, a day, or a day and a year", () => {
  const now = new Date(2026, 11, 20, 15, 0, 0).getTime();
  const at = (day, hour, minute) => new Date(2026, 11, day, hour, minute).getTime();
  assert.equal(core.when(at(20, 14, 32), now), "14:32");
  assert.equal(core.when(at(19, 9, 5), now), "yesterday 09:05");
  assert.equal(core.when(at(2, 11, 0), now), "02 Dec");
  assert.equal(core.when(new Date(2025, 11, 2, 11, 0).getTime(), now), "02 Dec 2025");
  assert.equal(core.when(now - 20_000, now), "just now");
  assert.equal(core.when(0, now), "");
});

test("folders come first whatever the sort, and names sort by their numbers", () => {
  const rows = [
    { name: "chapter 10.md", folder: false, size: 10, at: 1 },
    { name: "chapter 2.md", folder: false, size: 20, at: 2 },
    { name: "zebra", folder: true, size: 0, at: 3 },
    { name: "Alpha", folder: true, size: 0, at: 4 },
  ];
  const byName = core.sortEntries(rows, { by: "name" });
  assert.deepEqual(
    byName.map((row) => row.name),
    ["Alpha", "zebra", "chapter 2.md", "chapter 10.md"],
  );
  // Reversed, the folders are still on top and only the files flip.
  const reversed = core.sortEntries(rows, { by: "name", dir: -1 });
  assert.deepEqual(
    reversed.map((row) => row.name),
    ["zebra", "Alpha", "chapter 10.md", "chapter 2.md"],
  );
  const bySize = core.sortEntries(rows, { by: "size" });
  assert.equal(bySize[2].name, "chapter 10.md");
  const byWhen = core.sortEntries(rows, { by: "when", dir: -1 });
  assert.equal(byWhen[2].name, "chapter 2.md");
});

test("a search matches part of a name and ignores case", () => {
  const rows = [{ name: "Report.pdf" }, { name: "notes.txt" }];
  assert.equal(core.matchQuery(rows, "REP").length, 1);
  assert.equal(core.matchQuery(rows, "").length, 2);
  assert.equal(core.matchQuery(rows, "nothing").length, 0);
});

test("a name is refused with the rule it broke", () => {
  assert.deepEqual(core.validName("holiday.png"), { ok: true, name: "holiday.png" });
  assert.match(core.validName("  ").reason, /cannot be empty/);
  assert.match(core.validName("..").reason, /this folder or its parent/);
  assert.match(core.validName("a/b.txt").reason, /cannot hold/);
  assert.match(core.validName("what?.txt").reason, /cannot hold/);
  assert.match(core.validName("trailing.").reason, /dot or a space/);
  assert.match(core.validName("CON").reason, /device/);
  assert.match(core.validName("con.txt").reason, /device/);
  assert.match(core.validName("x".repeat(200)).reason, /too long/);
});

test("a name that is taken gets a number, never a replaced file", () => {
  assert.equal(core.freeName("report.txt", []), "report.txt");
  assert.equal(core.freeName("report.txt", ["report.txt"]), "report (2).txt");
  assert.equal(
    core.freeName("report.txt", ["REPORT.TXT", "report (2).txt"]),
    "report (3).txt",
  );
  assert.equal(core.freeName("no-extension", ["no-extension"]), "no-extension (2)");
  assert.equal(core.freeName(".env", [".env"]), ".env (2)");
});

test("the folder above is worked out the same way on Windows and on Linux", () => {
  assert.equal(core.parentOf("/home/dhairy"), "/home");
  assert.equal(core.parentOf("/home"), "/");
  assert.equal(core.parentOf("/"), null);
  assert.equal(core.parentOf("C:\\Users\\Dhairy"), "C:\\Users");
  assert.equal(core.parentOf("C:\\Users"), "C:\\");
  assert.equal(core.parentOf("C:\\"), null);
  assert.equal(core.parentOf(""), null);
});

test("the path is broken into the pieces a person clicks", () => {
  assert.deepEqual(
    core.crumbs("/home/dhairy/Downloads").map((piece) => piece.label),
    ["/", "home", "dhairy", "Downloads"],
  );
  const windows = core.crumbs("C:\\Users\\Dhairy");
  assert.deepEqual(windows.map((piece) => piece.label), ["C:", "Users", "Dhairy"]);
  assert.equal(windows[0].path, "C:\\");
  assert.equal(windows[2].path, "C:\\Users\\Dhairy");
});

test("the summary counts what is in the folder and how big the files are", () => {
  assert.equal(core.summary([]), "This folder is empty.");
  const rows = [
    { name: "a", folder: true, size: 0 },
    { name: "b.txt", folder: false, size: 1024 },
    { name: "c.txt", folder: false, size: 1024 },
  ];
  assert.equal(core.summary(rows), "3 items · 1 folder · 2 files · 2.0 KB");
  assert.equal(
    core.summary([{ name: "one", folder: false, size: 10 }]),
    "1 item · 0 folders · 1 file · 10 B",
  );
});

test("a program runs when it is opened, and a document does not", () => {
  assert.equal(core.runsOnOpen("setup.exe"), true);
  assert.equal(core.runsOnOpen("build.BAT"), true);
  assert.equal(core.runsOnOpen("script.ps1"), true);
  assert.equal(core.runsOnOpen("app.AppImage"), true);
  assert.equal(core.runsOnOpen("notes.txt"), false);
  assert.equal(core.runsOnOpen("photo.png"), false);
  assert.equal(core.runsOnOpen("main.js"), false);
  assert.match(core.runQuestion("setup.exe"), /Run "setup\.exe"\? A program can change this PC/);
});

test("the question before a deletion says whether it can be undone", () => {
  assert.equal(
    core.questionFor({ name: "report.txt" }),
    'Move "report.txt" to the Recycle Bin?',
  );
  assert.match(
    core.questionFor({ name: "build", folder: true, permanent: true }),
    /for good\? This cannot be undone/,
  );
  assert.match(core.questionFor({ count: 3 }), /3 items/);
});

test("a shortcut asks before it runs, like any program", () => {
  const explorer = require("../app/explorer-core");
  for (const name of ["a.lnk", "a.url", "a.reg", "a.msc", "a.exe"])
    assert.equal(explorer.runsOnOpen(name), true, name);
  assert.match(explorer.runQuestion("a.lnk"), /Run "a\.lnk"\?/);
});

test("deleting a folder says what goes with it", () => {
  const explorer = require("../app/explorer-core");
  assert.match(explorer.questionFor({ name: "work", folder: true }), /everything inside it/);
  assert.doesNotMatch(explorer.questionFor({ name: "a.txt" }), /everything inside it/);
});
