// A first pass over every line of the app: does it compile, does every module it
// asks for exist, and are there shapes that have already caused real bugs here.
// This is the machine half of the audit. The rest is reading, file by file.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const folders = ["app", "scripts", "test"];

function filesIn(dir) {
  const out = [];
  const walk = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".js") || entry.name.endsWith(".cjs")) out.push(full);
    }
  };
  walk(dir);
  return out;
}

function resolveFrom(file, spec) {
  if (spec.startsWith(".")) {
    const base = path.resolve(path.dirname(file), spec);
    for (const candidate of [base, base + ".js", base + ".json", path.join(base, "index.js")])
      if (fs.existsSync(candidate)) return candidate;
    return "";
  }
  try {
    require.resolve(spec, { paths: [path.dirname(file)] });
    return "package";
  } catch {
    return "";
  }
}

// Comments and the insides of template strings are not code: a require in a
// doc comment is not a missing module, and a flag named in a comment is not a
// call. Strip them before looking at shapes.
function code(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1 ")
    .replace(/`(?:[^`\\]|\\.)*`/g, "``")
    // Quoted text is not code either: a base64 digest ends in "==" and is not a
    // comparison. Without this the loose-equality count was mostly padding.
    .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""');
}

const report = {
  files: 0,
  lines: 0,
  syntax: [],
  missing: [],
  duplicates: [],
  shapes: [],
  biggest: [],
  byFile: [],
};

for (const folder of folders) {
  const dir = path.join(root, folder);
  if (!fs.existsSync(dir)) continue;
  for (const file of filesIn(dir)) {
    const name = path.relative(root, file).split(path.sep).join("/");
    const text = fs.readFileSync(file, "utf8");
    const lines = text.split("\n");
    report.files += 1;
    report.lines += lines.length;
    report.byFile.push({ name, lines: lines.length });
    // Compiled the way Node loads a CommonJS file, so a top-level return is
    // legal here just as it is there.
    try {
      // A leading #! line is legal in a script Node loads and illegal in a bare
      // vm.Script, so it comes off first.
      const source = text.startsWith("#!") ? text.replace(/^#![^\n]*\n?/, "") : text;
      new vm.Script(
        "(function (exports, require, module, __filename, __dirname) {" +
          source +
          "\n})",
        { filename: file },
      );
    } catch (error) {
      report.syntax.push({ name, reason: String(error?.message || error) });
    }
    const body = code(text);
    // The same text with quoted strings kept: a flag is only visible inside one.
    const bare = text
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
    for (const hit of body.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)) {
      if (!resolveFrom(file, hit[1]))
        report.missing.push({ name, module: hit[1] });
    }
    const top = new Map();
    code(text).split("\n").forEach((line, index) => {
      const single = /^(?:const|let|class)\s+([A-Za-z_$][\w$]*)/.exec(line);
      if (single) {
        if (top.has(single[1]))
          report.duplicates.push({ name, binding: single[1], lines: [top.get(single[1]) + 1, index + 1] });
        else top.set(single[1], index);
      }
    });
    // Shapes that have already cost this project real bugs.
    if (/process\.execPath\s*,\s*\[\s*["']--/.test(bare))
      report.shapes.push({ name, shape: "runs process.execPath with a node flag, which inside a packaged build is the app itself" });
    if (/setTimeout\(\s*["']/.test(bare))
      report.shapes.push({ name, shape: "setTimeout with a string, which runs code from text" });
    const swallowed = (body.match(/catch\s*\{\s*\}/g) || []).length;
    if (swallowed > 20)
      report.shapes.push({ name, shape: swallowed + " empty catch blocks; check that none hides a failure that matters" });
    // `x != null` is the deliberate way to say "neither null nor undefined",
    // so it is not counted; a real loose comparison is.
    const loose = (
      body.match(
        /[^=!<>]==(?!=)(?!\s*(?:null|undefined)\b)|[^!]!=(?!=)(?!\s*(?:null|undefined)\b)/g,
      ) || []
    ).length;
    if (loose > 5) report.shapes.push({ name, shape: loose + " loose equality comparisons" });
  }
}

report.biggest = report.byFile.sort((a, b) => b.lines - a.lines).slice(0, 10);
report.byFile.sort((a, b) => a.name.localeCompare(b.name));

console.log("AUDIT-JSON " + JSON.stringify(report));
