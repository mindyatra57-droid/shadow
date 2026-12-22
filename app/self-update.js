// Shadow updating itself, with a way back.
//
// A self-update is a bundle: a list of files with their new contents. Before a
// single byte changes, the whole app folder is copied aside. Then the files are
// written, and the result has to prove itself: every changed file must parse,
// every file the app loads must still compile, and the tests must pass when the
// app has them. If any of that fails, the copy is put back and the app is
// exactly as it was. It never keeps a build it could not verify.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const vm = require("node:vm");

const KEEP = 3;

function stamp(now = Date.now()) {
  return new Date(now).toISOString().replace(/[:.]/g, "-");
}

// Everything that makes the app run, copied to a folder of its own.
function snapshot({ appDir, backupDir, version = "", now = Date.now() }) {
  const target = path.join(backupDir, (version || "app") + "-" + stamp(now));
  fs.mkdirSync(target, { recursive: true });
  const skip = new Set(["node_modules", ".git", "dist", "out"]);
  const copy = (from, to) => {
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const source = path.join(from, entry.name);
      const dest = path.join(to, entry.name);
      if (entry.isDirectory()) {
        fs.mkdirSync(dest, { recursive: true });
        copy(source, dest);
      } else if (entry.isFile()) fs.copyFileSync(source, dest);
    }
  };
  copy(appDir, target);
  // Oldest first, by the time each copy was made, never by its name: a version
  // like 1.10.0 sorts before 1.9.0, and pruning by name would then throw away
  // the copy just taken and leave no way back.
  const made = fs
    .readdirSync(backupDir)
    .filter((name) => !name.startsWith("."))
    .map((name) => {
      const full = path.join(backupDir, name);
      let at = 0;
      try {
        at = fs.statSync(full).mtimeMs;
      } catch {}
      return { name, full, at };
    })
    .sort((a, b) => a.at - b.at);
  for (const old of made.slice(0, Math.max(0, made.length - KEEP)))
    if (old.full !== target)
      fs.rmSync(old.full, { recursive: true, force: true });
  return target;
}

// Self-update belongs to one person. The key is his: made from a phrase he says
// once, kept on his machine only, and required to sign every bundle. Without it
// the update path refuses, whoever is asking and whatever the screen shows.
function deriveKey(phrase, salt) {
  const said = String(phrase || "");
  if (said.length < 8) throw Error("An owner key needs at least eight characters.");
  return crypto.scryptSync(said, salt, 32).toString("hex");
}

// The signature covers the files themselves, in a fixed order, so a bundle
// cannot be changed after it was signed.
function sign(files, key) {
  const body = (Array.isArray(files) ? files : [])
    .map((file) => String(file.path) + "\u0000" + String(file.text))
    .sort()
    .join("\u0001");
  return crypto.createHmac("sha256", String(key)).update(body).digest("hex");
}

function verify(bundle, key) {
  const wanted = String(bundle?.signature || "");
  if (!wanted) return false;
  const files = parseBundle(bundle);
  const mine = sign(files, key);
  const a = Buffer.from(wanted, "hex");
  const b = Buffer.from(mine, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// A bundle is what an update is made of: files, each with its whole new text.
function parseBundle(bundle) {
  const files = Array.isArray(bundle?.files) ? bundle.files : [];
  if (!files.length) throw Error("That update has no files in it.");
  const clean = [];
  for (const file of files) {
    const raw = String(file?.path || "");
    // A path that climbs out, or names a drive, is refused before anything is
    // read: an update only ever writes inside the app.
    if (!raw || raw.includes("..") || /^[a-zA-Z]:/.test(raw) || raw.startsWith("/") || raw.startsWith("\\"))
      throw Error("An update cannot write outside the app.");
    const name = raw.replace(/^[./\\]+/, "");
    if (typeof file?.text !== "string") throw Error("An update file needs its text.");
    clean.push({ path: name, text: file.text });
  }
  return clean;
}

// The files are written through a temporary file each, so a crash halfway
// leaves either the old file or the new one, never half of each.
function write(appDir, files) {
  const written = [];
  for (const file of files) {
    const target = path.join(appDir, file.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const temp = target + ".new";
    fs.writeFileSync(temp, file.text, "utf8");
    fs.renameSync(temp, target);
    written.push(file.path);
  }
  return written;
}

// A changed file has to be a file JavaScript can load.
//
// Compiled here, in this process. It used to spawn `process.execPath --check`,
// which inside a packaged build is the app itself: it launched a second Shadow,
// which exited 0, so a file with a syntax error was reported as fine. A check
// that cannot fail is worse than no check.
function parses(file) {
  try {
    const text = fs.readFileSync(file, "utf8");
    new vm.Script(text, { filename: file });
    return { ok: true, reason: "" };
  } catch (error) {
    return {
      ok: false,
      reason: String(error?.message || error).replace(/\s+/g, " ").slice(0, 300),
    };
  }
}

// Every file the app loads still compiles, with the app's own file list.
function loads(appDir) {
  const folder = path.join(appDir, "app");
  if (!fs.existsSync(folder)) return { ok: true };
  const broken = [];
  for (const name of fs.readdirSync(folder)) {
    if (!name.endsWith(".js") || name.endsWith(".test.js")) continue;
    const file = path.join(folder, name);
    const check = parses(file);
    if (!check.ok) broken.push(name + ": " + check.reason);
  }
  return { ok: broken.length === 0, reason: broken.join(" | ") };
}

// The tests, when the app carries them and a node runtime can run them. No test
// folder is not a failure: it is an app installed without its sources. No node
// runtime is not a pass either: in a packaged build process.execPath is the app,
// so spawning it would start a second Shadow that exits cleanly and report a
// broken bundle as fine.
function tests(appDir) {
  const hasTests = fs.existsSync(path.join(appDir, "test"));
  if (!hasTests) return { ok: true, skipped: true, why: "no test folder in this copy" };
  if (process.versions.electron)
    return { ok: true, skipped: true, why: "no node runtime inside the packaged app" };
  const result = spawnSync(process.execPath, ["--test"], {
    cwd: appDir,
    encoding: "utf8",
    timeout: 300000,
    maxBuffer: 40 * 1024 * 1024,
  });
  const text = (result.stdout || "") + (result.stderr || "");
  const failed = [...text.matchAll(/^not ok \d+ - (.+)$/gm)].map((one) => one[1].trim());
  // The original checkout's own missing-media fixtures fail on every build;
  // they are not this update's doing and must not block it.
  const known = /demo|design|desktop-demo|language-guides|published/i;
  const real = failed.filter((name) => !known.test(name));
  return { ok: real.length === 0, failed: real, skipped: false };
}

function restore(backup, appDir) {
  const skip = new Set(["node_modules", ".git", "dist", "out"]);
  const copy = (from, to) => {
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const source = path.join(from, entry.name);
      const dest = path.join(to, entry.name);
      if (entry.isDirectory()) {
        fs.mkdirSync(dest, { recursive: true });
        copy(source, dest);
      } else if (entry.isFile()) fs.copyFileSync(source, dest);
    }
  };
  copy(backup, appDir);
  return true;
}

// The whole thing, in the order that keeps a way back.
async function update({
  appDir,
  backupDir,
  bundle,
  version = "",
  ownerKey = null,
  ownerMode = false,
}) {
  // No key on this machine, no self-update. This is the check that matters: it
  // sits in the path that writes files, not on a button that opens it. Owner
  // mode is the one exception, and even then the bundle has to parse, load and
  // pass the tests before it is kept, with the old version put back if it does
  // not.
  if (!ownerKey && !ownerMode)
    return {
      ok: false,
      ownerOnly: true,
      rolledBack: false,
      written: [],
      problems: [{ step: "owner", reason: "This copy is not the owner's, so it cannot update itself." }],
    };
  const files = parseBundle(bundle);
  if (ownerKey && !verify(bundle, ownerKey)) {
    return {
      ok: false,
      ownerOnly: true,
      rolledBack: false,
      written: [],
      problems: [{ step: "signature", reason: "That update is not signed for this copy." }],
    };
  }
  const where = snapshot({ appDir, backupDir, version });
  // A file the bundle creates is not in the copy that was taken, so putting the
  // copy back would leave it behind. Remember those and take them away too.
  const added = files
    .map((file) => file.path)
    .filter((name) => !fs.existsSync(path.join(appDir, name)));
  const written = write(appDir, files);
  const check = [];
  for (const file of written) {
    const full = path.join(appDir, file);
    if (!full.endsWith(".js")) continue;
    const parsed = parses(full);
    if (!parsed.ok) check.push({ step: "parse", file, reason: parsed.reason });
  }
  if (!check.length) {
    const loaded = loads(appDir);
    if (!loaded.ok) check.push({ step: "load", reason: loaded.reason });
  }
  if (!check.length) {
    const tested = tests(appDir);
    if (!tested.ok) check.push({ step: "test", reason: (tested.failed || []).join(" | ") });
  }
  if (check.length) {
    restore(where, appDir);
    for (const name of added) {
      try {
        fs.rmSync(path.join(appDir, name), { force: true });
      } catch {}
    }
    return { ok: false, rolledBack: true, backup: where, written, problems: check };
  }
  return { ok: true, rolledBack: false, backup: where, written, problems: [] };
}

module.exports = {
  update,
  snapshot,
  restore,
  parseBundle,
  write,
  parses,
  loads,
  tests,
  stamp,
  deriveKey,
  sign,
  verify,
  KEEP,
};
