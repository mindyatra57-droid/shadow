// A timer that re-arms itself runs later, in its own function. A name it reads
// has to be in scope there, not in whatever function happened to start it.
//
// This is the shape that broke the app on his PC: shouldRearm was required
// inside enableWake() and read inside scheduleRearm(), so every re-arm threw
// "shouldRearm is not defined" and the app looked dead.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const APP = path.join(__dirname, "..", "app");

// The ranges of every function body in a file, with the name it belongs to.
function functions(source) {
  const found = [];
  const pattern = /(?:^|\n)\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  let match;
  while ((match = pattern.exec(source))) {
    const open = source.indexOf("{", match.index);
    if (open < 0) continue;
    let depth = 0;
    let end = open;
    for (let i = open; i < source.length; i++) {
      if (source[i] === "{") depth++;
      else if (source[i] === "}") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    found.push({ name: match[1], start: match.index, open, end });
  }
  return found;
}

function enclosing(list, index) {
  let best = null;
  for (const fn of list)
    if (index > fn.open && index < fn.end && (!best || fn.open > best.open)) best = fn;
  return best;
}

// Every `const { a, b } = require(...)` inside a function, and where it lives.
function destructured(source, list) {
  const out = [];
  const pattern = /const\s*\{([^}]+)\}\s*=\s*require\(/g;
  let match;
  while ((match = pattern.exec(source))) {
    const where = enclosing(list, match.index);
    if (!where) continue; // top level: in scope everywhere
    for (const name of match[1].split(",").map((one) => one.trim().split(":")[0].trim()))
      if (name) out.push({ name, where: where.name });
  }
  return out;
}

test("every name a function takes from a require is used inside that function", () => {
  const problems = [];
  for (const file of fs.readdirSync(APP)) {
    if (!file.endsWith(".js")) continue;
    const source = fs.readFileSync(path.join(APP, file), "utf8");
    const list = functions(source);
    for (const { name, where } of destructured(source, list)) {
      const pattern = new RegExp("\\b" + name.replace(/[$]/g, "\\$") + "\\b", "g");
      let match;
      while ((match = pattern.exec(source))) {
        const inside = enclosing(list, match.index);
        if (inside && inside.name === where) continue;
        // The declaration line itself is inside the same function.
        if (!inside) continue; // module scope: fine
        problems.push(file + ": " + name + " is taken from a require inside " + where + "() and used in " + inside.name + "()");
        break;
      }
    }
  }
  assert.deepEqual(problems, []);
});

test("the re-arm timer can read shouldRearm where it runs", () => {
  const source = fs.readFileSync(path.join(APP, "shadow.js"), "utf8");
  const list = functions(source);
  const timer = list.find((fn) => fn.name === "scheduleRearm");
  assert.ok(timer, "scheduleRearm is gone");
  const body = source.slice(timer.open, timer.end);
  assert.match(body, /shouldRearm\(/, "the re-arm timer no longer asks whether to re-arm");
  // It has to be available at module scope, not inside enableWake().
  const top = source.slice(0, list[0].start);
  assert.match(
    top,
    /const\s*\{[^}]*\bshouldRearm\b[^}]*\}\s*=\s*require\(/,
    "shouldRearm is not required at module scope, so the timer would throw",
  );
});

test("a timer callback only reads names that are in scope", () => {
  // The shape that broke: a name required inside another function and read in
  // the timer. Every name the timer calls has to be declared somewhere in the
  // file (module scope, a sibling function, or inside the timer itself).
  const source = fs.readFileSync(path.join(APP, "shadow.js"), "utf8");
  const declared = new Set();
  for (const match of source.matchAll(/\b(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/g))
    declared.add(match[1]);
  for (const match of source.matchAll(/\b(?:const|let|var)\s*\{([^}]+)\}/g))
    for (const name of match[1].split(",").map((one) => one.trim().split(":")[0].trim()))
      if (name) declared.add(name);
  const list = functions(source);
  const timer = list.find((fn) => fn.name === "scheduleRearm");
  const body = source.slice(timer.open, timer.end);
  // A call, not a method on something else: no dot before the name.
  const used = new Set(
    [...body.matchAll(/(?:^|[^.\w$])([a-z][A-Za-z0-9_$]*)\s*\(/g)].map((one) => one[1]),
  );
  const known = new Set([
    "if", "for", "while", "switch", "catch", "return", "typeof", "function",
    // Timers and other globals are in scope everywhere.
    "setTimeout", "clearTimeout", "setInterval", "clearInterval", "require",
    "String", "Number", "Boolean", "JSON", "Math", "Date",
  ]);
  const missing = [...used].filter((name) => !declared.has(name) && !known.has(name));
  assert.deepEqual(missing, [], "the timer reads names that are not in scope: " + missing.join(", "));
});

// The shouldRearm bug, generalised: a name that a function reads but that is
// only initialised later - or only inside a different function - throws the
// moment that function runs. This reads every app file and fails on the shape,
// so the same crash cannot come back a third time under another name.
function appFiles() {
  const dir = path.join(__dirname, "..", "app");
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".js"))
    .map((name) => ({ name, text: fs.readFileSync(path.join(dir, name), "utf8") }));
}

function moduleBindings(lines) {
  const bindings = new Map();
  lines.forEach((line, index) => {
    const single = /^(?:const|let|class)\s+([A-Za-z_$][\w$]*)/.exec(line);
    if (single) return bindings.set(single[1], index);
    const many = /^(?:const|let)\s*\{([^}]*)\}/.exec(line);
    if (many)
      for (const part of many[1].split(",")) {
        const name = part.split(/[:=]/)[0].trim();
        if (/^[A-Za-z_$][\w$]*$/.test(name)) bindings.set(name, index);
      }
  });
  return bindings;
}

test("no app file reads a module binding that is only declared further down and used before it", () => {
  const problems = [];
  for (const file of appFiles()) {
    const lines = file.text.split("\n");
    const bindings = moduleBindings(lines);
    lines.forEach((line, index) => {
      // A top-level call that runs while the module is still loading.
      const call = /^([A-Za-z_$][\w$]*)\(/.exec(line);
      if (!call) return;
      const declared = bindings.get(call[1]);
      if (declared !== undefined && declared > index)
        problems.push(
          file.name + ":" + (index + 1) + " calls " + call[1] + "() before its declaration on line " + (declared + 1),
        );
    });
  }
  assert.deepEqual(problems, []);
});

test("the re-arm path requires shouldRearm once, at module scope, before any use", () => {
  const text = fs.readFileSync(path.join(__dirname, "..", "app", "shadow.js"), "utf8");
  const lines = text.split("\n");
  // The shape is what matters: module scope, before any use. Other names may
  // come from the same require, as canRestart does.
  const declared = lines.findIndex((line) =>
    /^const \{[^}]*\bshouldRearm\b[^}]*\} = require\("\.\/wake"\);$/.test(line),
  );
  assert.ok(declared >= 0, "shouldRearm must be required at module scope");
  const firstUse = lines.findIndex((line) => /shouldRearm\s*\(/.test(line));
  assert.ok(firstUse > declared, "shouldRearm must be required before it is used");
  // And nothing may shadow it inside a function, which is how it went missing.
  assert.equal(
    lines.filter((line) => /^\s+(?:const|let|var)\s*\{[^}]*shouldRearm/.test(line)).length,
    0,
    "shouldRearm must not be destructured inside a function",
  );
});
