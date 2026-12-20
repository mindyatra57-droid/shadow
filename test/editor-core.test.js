const test = require("node:test");
const assert = require("node:assert/strict");

const core = require("../app/editor-core");

test("a file's suffix says which language it is written in", () => {
  assert.equal(core.languageOf("app/main.js"), "javascript");
  assert.equal(core.languageOf("notes.tsx"), "typescript");
  assert.equal(core.languageOf("C:\\work\\script.PS1"), "powershell");
  assert.equal(core.languageOf("style.css"), "css");
  assert.equal(core.languageOf("page.html"), "html");
  assert.equal(core.languageOf("README.md"), "markdown");
  assert.equal(core.languageOf("data.json"), "json");
  assert.equal(core.languageOf("server.py"), "python");
  assert.equal(core.languageOf("README"), "text");
});

test("a picture or a program is not opened as text", () => {
  assert.equal(core.isBinaryName("photo.png"), true);
  assert.equal(core.isBinaryName("setup.exe"), true);
  assert.equal(core.isBinaryName("book.pdf"), true);
  assert.equal(core.isBinaryName("main.js"), false);
  assert.equal(core.isBinaryName("notes.txt"), false);
});

test("a file with a NUL byte in it is not text, whatever it is called", () => {
  assert.equal(core.looksBinary("hello\u0000world"), true);
  assert.equal(core.looksBinary("hello world"), false);
  assert.equal(core.trimBom("\uFEFFhello"), "hello");
});

test("lines and the caret position are counted the way the status bar shows them", () => {
  assert.equal(core.countLines(""), 1);
  assert.equal(core.countLines("one"), 1);
  assert.equal(core.countLines("one\ntwo"), 2);
  assert.deepEqual(core.lineCol("one\ntwo", 0), { line: 1, column: 1 });
  assert.deepEqual(core.lineCol("one\ntwo", 4), { line: 2, column: 1 });
  assert.deepEqual(core.lineCol("one\ntwo", 6), { line: 2, column: 3 });
});

test("a javascript file is coloured by what each run of text is", () => {
  const lines = core.tokenize('const x = 42; // note\nlet s = "hi";', "javascript");
  const kinds = lines.map((line) => line.map((token) => token.t));
  assert.deepEqual(kinds[0], ["keyword", "plain", "plain", "plain", "punct", "plain", "number", "punct", "plain", "comment"]);
  assert.equal(lines[0][0].v, "const");
  assert.equal(lines[0][6].v, "42");
  assert.ok(kinds[1].includes("string"));
  assert.equal(lines[1].find((token) => token.t === "string").v, '"hi"');
});

test("a comment that runs over several lines is still one comment", () => {
  const lines = core.tokenize("/* one\n two */\ncode", "javascript");
  assert.equal(lines.length, 3);
  assert.equal(lines[0][0].t, "comment");
  assert.equal(lines[1][0].t, "comment");
  assert.equal(lines[2][0].v, "code");
});

test("python and the shell use # for comments", () => {
  const python = core.tokenize("# note\ndef f(x):\n  return x", "python");
  assert.equal(python[0][0].t, "comment");
  assert.equal(python[1][0].t, "keyword");
  assert.equal(python[1][0].v, "def");
  const shell = core.tokenize("echo hi # done", "shell");
  assert.equal(shell[0].at(-1).t, "comment");
});

test("json names a key as a key and a value as a string", () => {
  const lines = core.tokenize('{"name": "shadow", "n": 2}', "json");
  const tokens = lines[0];
  assert.equal(tokens.find((token) => token.t === "key").v, '"name"');
  assert.equal(tokens.filter((token) => token.t === "string")[0].v, '"shadow"');
  assert.equal(tokens.find((token) => token.t === "number").v, "2");
});

test("an html tag is a tag, its attributes are attributes and its values are strings", () => {
  const lines = core.tokenize('<div class="a">text</div>', "html");
  const tokens = lines[0];
  assert.equal(tokens.find((token) => token.t === "tag").v, "div");
  assert.equal(tokens.find((token) => token.t === "attr").v, "class");
  assert.equal(tokens.find((token) => token.t === "string").v, '"a"');
  assert.ok(tokens.some((token) => token.t === "plain" && token.v === "text"));
});

test("markdown colours a heading, a bold word and a code span", () => {
  const lines = core.tokenize("# Title\nsome **bold** and `code`", "markdown");
  assert.equal(lines[0][0].t, "heading");
  assert.equal(lines[1].find((token) => token.t === "bold").v, "**bold**");
  assert.equal(lines[1].find((token) => token.t === "code").v, "`code`");
});

test("plain text is one token per line, and nothing is coloured", () => {
  const lines = core.tokenize("one\ntwo", "text");
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0], [{ t: "plain", v: "one" }]);
  assert.equal(core.tokenize("", "text")[0][0].v, "");
});

test("the tokenizer keeps every character, so colouring cannot change the file", () => {
  const text = 'function f(a) {\n  return "x" + a; // done\n}\n';
  const rebuilt = core
    .tokenize(text, "javascript")
    .map((line) => line.map((token) => token.v).join(""))
    .join("\n");
  // Including the newline at the end: nothing added, nothing lost.
  assert.equal(rebuilt, text);
});

test("a file keeps the line endings it already had", () => {
  assert.equal(core.detectEol("a\r\nb"), "\r\n");
  assert.equal(core.detectEol("a\nb"), "\n");
  // The box on screen holds \n; the file gets its own endings back on save.
  assert.equal(core.toEol("a\r\nb\r\n", "\n"), "a\nb\n");
  assert.equal(core.toEol("a\nb", "\r\n"), "a\r\nb");
  assert.equal(core.toEol("a\nb", "\n"), "a\nb");
});

test("find counts every match and starts where the caret is", () => {
  assert.deepEqual(core.find("abc abc abc", "abc", 0), { count: 3, index: 0 });
  assert.deepEqual(core.find("abc abc abc", "abc", 1), { count: 3, index: 4 });
  // Past the last match it wraps to the first, so pressing find keeps moving.
  assert.deepEqual(core.find("abc abc", "abc", 5), { count: 2, index: 0 });
  assert.deepEqual(core.find("abc", "", 0), { count: 0, index: -1 });
  assert.deepEqual(core.find("abc", "zz", 0), { count: 0, index: -1 });
});

test("a file that changed on disk is noticed before it is overwritten", () => {
  const opened = { size: 10, mtimeMs: 1000 };
  assert.equal(core.changedSince(opened, { size: 10, mtimeMs: 1000 }), false);
  assert.equal(core.changedSince(opened, { size: 11, mtimeMs: 1000 }), true);
  assert.equal(core.changedSince(opened, { size: 10, mtimeMs: 2000 }), true);
  assert.equal(core.changedSince(null, { size: 1, mtimeMs: 1 }), false);
});

test("tab indents the line it is on, and a selection indents every line in it", () => {
  const one = core.indent("abc", 0, 0, 2);
  assert.equal(one.text, "  abc");
  assert.equal(one.start, 2);
  const block = core.indent("a\nb", 0, 3, 2);
  assert.equal(block.text, "  a\n  b");
});
