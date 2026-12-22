// What owner mode can actually do to this copy, in one place.
//
// Every function here answers with words he can hear. Nothing is reported as
// working unless it was just read from this machine: no capability is described
// from memory, which is how an app ends up claiming it can see a log it cannot
// open.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const mb = (bytes) => Math.round((Number(bytes) || 0) / (1024 * 1024));
const days = (ms) => Math.round(ms / 86400000);

function diskFree(dir) {
  try {
    // Windows has no statfs in Node; PowerShell's Get-PSDrive is the one that
    // answers there. Linux and macOS answer directly.
    if (process.platform === "win32") {
      const out = execFileSync(
        "powershell",
        ["-NoProfile", "-Command", "(Get-PSDrive -Name ((Split-Path -Qualifier '" + dir + "').TrimEnd(':'))).Free"],
        { encoding: "utf8", timeout: 8000 },
      ).trim();
      return Number(out) || 0;
    }
    const stat = fs.statfsSync(dir);
    return stat.bavail * stat.bsize;
  } catch {
    return 0;
  }
}

// The numbers the panel shows and the diagnostic report reads.
function snapshot({ dir = "", version = "", provider = "", language = "", owner = false, log = null } = {}) {
  const memory = process.memoryUsage();
  const data = log || { errors: [], attempts: [], devices: [] };
  const day = Date.now() - 86400000;
  const recentErrors = (data.errors || []).filter((one) => Date.parse(one.at) >= day);
  const wrong = (data.attempts || []).filter((one) => one.ok !== true);
  return {
    version,
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron || "",
    node: process.versions.node,
    uptimeHours: Math.round((process.uptime() / 3600) * 10) / 10,
    memoryUsedMb: mb(memory.rss),
    memoryFreeMb: mb(os.freemem()),
    diskFreeMb: dir ? mb(diskFree(dir)) : 0,
    provider: provider || "none",
    language: language || "",
    owner: owner === true,
    errors24h: recentErrors.length,
    errorsTotal: (data.errors || []).length,
    gateAttempts: (data.attempts || []).length,
    gateWrong: wrong.length,
    lastError: recentErrors[0] ? recentErrors[0].text : "",
    deviceId: (data.devices?.[0]?.id || "").slice(0, 8),
  };
}

// A report he can hear, in the language he speaks.
function report(snap, { english = false } = {}) {
  if (english)
    return (
      "Here is what I can see on this PC right now. Version " + snap.version + " on " + snap.platform +
      ". Memory in use " + snap.memoryUsedMb + " MB, free " + snap.memoryFreeMb + " MB. Disk free " +
      snap.diskFreeMb + " MB. Running for " + snap.uptimeHours + " hours. Model connection: " + snap.provider +
      ". Language: " + snap.language + ". Owner mode: " + (snap.owner ? "on" : "off") + ". Errors in the last 24 hours: " +
      snap.errors24h + " of " + snap.errorsTotal + " recorded. Owner gate attempts: " + snap.gateAttempts +
      ", wrong " + snap.gateWrong + "." + (snap.lastError ? " Newest error: " + snap.lastError.slice(0, 200) : "")
    );
  return (
    "Yeh sab main is PC par abhi dekh sakta hoon. Version " + snap.version + ", " + snap.platform +
    ". Memory " + snap.memoryUsedMb + " MB use ho rahi hai, " + snap.memoryFreeMb + " MB free. Disk " +
    snap.diskFreeMb + " MB free. " + snap.uptimeHours + " ghante se chal raha hoon. Model connection: " +
    snap.provider + ". Language: " + snap.language + ". Owner mode: " + (snap.owner ? "on" : "off") +
    ". Pichhle 24 ghante mein " + snap.errors24h + " error, total " + snap.errorsTotal + " record hue. Owner gate ki " +
    snap.gateAttempts + " koshish, galat " + snap.gateWrong + "." +
    (snap.lastError ? " Naya error: " + snap.lastError.slice(0, 200) : " Koi naya error nahi.")
  );
}

// The checks that would catch a broken copy, run now, not remembered.
function diagnose({ dir = "", version = "", provider = "", language = "", owner = false, log = null } = {}) {
  const snap = snapshot({ dir, version, provider, language, owner, log });
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok, detail });
  add("app files", fs.existsSync(path.join(__dirname, "main.js")), "app/main.js");
  add("settings file", dir ? fs.existsSync(path.join(dir, "preferences.json")) : false, "preferences.json");
  add("error log", dir ? fs.existsSync(path.join(dir, "owner-log.json")) : false, "owner-log.json");
  add("disk space", snap.diskFreeMb > 500, snap.diskFreeMb + " MB free");
  add("memory", snap.memoryFreeMb > 200, snap.memoryFreeMb + " MB free");
  add("model connection", snap.provider !== "none", snap.provider);
  add("no new errors today", snap.errors24h === 0, snap.errors24h + " in 24h");
  const bad = checks.filter((one) => !one.ok);
  return { snap, checks, bad };
}

function diagnoseReport(result, { english = false } = {}) {
  const { snap, checks, bad } = result;
  if (!bad.length)
    return (
      (english
        ? "Diagnostics: everything I can check is fine. "
        : "Diagnostics: jo main check kar sakta hoon, sab theek hai. ") +
      checks.map((one) => one.name).join(", ") +
      ". " +
      report(snap, { english })
    );
  return (
    (english ? "Diagnostics found " : "Diagnostics mein ") +
    bad.length +
    (english ? " problem(s): " : " problem mile: ") +
    bad.map((one) => one.name + " (" + one.detail + ")").join("; ") +
    ". " +
    report(snap, { english })
  );
}

// Which files this copy is made of, and the words of one of them. Reading its
// own source, not introspection: the same files anyone can open in a folder.
function codeList() {
  const folder = path.join(__dirname);
  return fs
    .readdirSync(folder)
    .filter((name) => name.endsWith(".js") || name.endsWith(".html") || name.endsWith(".css"))
    .map((name) => ({ name, bytes: fs.statSync(path.join(folder, name)).size }))
    .sort((a, b) => b.bytes - a.bytes);
}

function codeRead(name) {
  const said = String(name || "").trim();
  if (!/^[a-zA-Z0-9._-]+\.(?:js|html|css)$/.test(said))
    return { ok: false, reason: "Name one file from the list, like main.js." };
  const file = path.join(__dirname, said);
  try {
    const text = fs.readFileSync(file, "utf8");
    return { ok: true, name: said, bytes: text.length, text: text.slice(0, 12000) };
  } catch {
    return { ok: false, reason: "There is no file called " + said + " in the app." };
  }
}

module.exports = { snapshot, report, diagnose, diagnoseReport, codeList, codeRead };
