// Going back one version.
//
// Every start records the version it is running as, so the app knows what it
// was before the last update. Rolling back fetches that version's own
// installer from GitHub and runs it: the file that was installed the first
// time, not a patched copy of the current one.
//
// A copy of every installer it fetches is kept on the PC, and the installer
// this app downloaded for its own update is kept too. A rollback then works
// even after the release has been deleted from GitHub, and a slow download
// says how far it has got instead of looking frozen.
const fs = require("node:fs");
const path = require("node:path");
const brand = require("./brand-data");

const KEEP = 20;

function file(userData) {
  return path.join(userData, "versions.json");
}

function read(userData) {
  try {
    const list = JSON.parse(fs.readFileSync(file(userData), "utf8"));
    if (!Array.isArray(list)) return [];
    return list.filter((e) => e && typeof e.version === "string" && e.version);
  } catch {
    return [];
  }
}

// Called once per start. The same version twice in a row is not a new entry.
function record(userData, version, now = Date.now()) {
  if (typeof version !== "string" || !version) return read(userData);
  const list = read(userData);
  if (list.length && list[list.length - 1].version === version) return list;
  const next = list.concat({ version, at: now }).slice(-KEEP);
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(file(userData), JSON.stringify(next), { mode: 0o600 });
  return next;
}

// The version that was running before this one: the entry recorded just
// before the current version. Null when this is the first one on the PC.
function previous(userData, current) {
  const list = read(userData);
  const at = list.map((e) => e.version).lastIndexOf(current);
  if (at > 0) return list[at - 1].version;
  if (at === 0) return null;
  // Not recorded here at all: the newest recorded version is the one before.
  return list.length ? list[list.length - 1].version : null;
}

// The file name comes from the brand and the platform, never from a literal:
// a renamed build publishes differently named assets, and a rollback that asked
// for the old name would 404, while on macOS it would fetch a Windows installer.
function setupName(platform = process.platform) {
  return platform === "darwin"
    ? brand.name + "-Mac-AppleSilicon.dmg"
    : brand.name + "-Windows-Setup.exe";
}

function installerUrl(repo, version, platform = process.platform) {
  return `https://github.com/${repo}/releases/download/v${version}/${setupName(platform)}`;
}

// Where a fetched installer is kept. It stays after the rollback, so the same
// version can be put back again without asking GitHub for it.
function installerPath(userData, version, platform = process.platform) {
  return path.join(userData, "rollback", setupName(platform).replace(brand.name + "-", brand.name + "-" + version + "-"));
}

function kept(userData, version) {
  try {
    const found = installerPath(userData, version);
    const stat = fs.statSync(found);
    return stat.isFile() && stat.size > 0 ? found : null;
  } catch {
    return null;
  }
}

// Keeps an installer this PC already has, so a later rollback does not need
// the release to still exist. Used for the file the updater downloaded.
function keep(userData, version, source) {
  if (typeof version !== "string" || !version || !source) return null;
  try {
    const stat = fs.statSync(source);
    if (!stat.isFile() || !stat.size) return null;
    const dest = installerPath(userData, version);
    if (path.resolve(source) === path.resolve(dest)) return dest;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(source, dest);
    return dest;
  } catch {
    return null;
  }
}

// Downloads the older installer, saying how far it has got, and hands it to
// the caller to run. It never runs anything itself: starting an installer is a
// person's decision.
async function fetchInstaller(url, dest, progress = () => {}) {
  const answer = await fetch(url, { redirect: "follow" });
  if (!answer.ok) return { ok: false, status: answer.status };
  const total = Number(answer.headers.get("content-length")) || 0;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  // A half written file is not an installer, so it is built beside the name
  // and only moved into place once all of it has arrived.
  const part = dest + ".part";
  const out = fs.openSync(part, "w");
  let bytes = 0;
  let said = -1;
  try {
    for await (const chunk of answer.body) {
      fs.writeSync(out, chunk);
      bytes += chunk.length;
      const percent = total ? Math.min(100, Math.floor((bytes / total) * 100)) : 0;
      if (percent !== said) {
        said = percent;
        progress(percent, bytes, total);
      }
    }
  } finally {
    fs.closeSync(out);
  }
  if (total && bytes !== total) {
    fs.rmSync(part, { force: true });
    return { ok: false, status: answer.status, reason: "incomplete", bytes, total };
  }
  fs.renameSync(part, dest);
  // With no length to count against, the end is the only certain reading.
  if (said < 100) progress(100, bytes, total || bytes);
  return { ok: true, path: dest, bytes };
}

async function prepare({
  userData,
  repo,
  current,
  target,
  download = fetchInstaller,
  progress = () => {},
}) {
  const version = target || previous(userData, current);
  if (!version)
    return {
      ok: false,
      reason: "no_previous",
      line: "There is no earlier version to go back to yet. This is the first one on this PC.",
    };
  if (version === current)
    return {
      ok: false,
      reason: "same",
      line: `That is the version already running (${current}).`,
    };
  const url = installerUrl(repo, version);
  const dest = installerPath(userData, version);
  const line = (bytes) =>
    `Got the ${version} installer${
      bytes ? ` (${Math.round(bytes / 1048576)} MB)` : ""
    }. Running it puts ${version} back over ${current}; your settings and key stay as they are. Say "roll back now" and I run it.`;
  // Already on this PC: no network, no wait, and it works offline.
  const ready = kept(userData, version);
  if (ready)
    return {
      ok: true,
      version,
      url,
      path: ready,
      bytes: fs.statSync(ready).size,
      cached: true,
      line: line(fs.statSync(ready).size),
    };
  let got;
  try {
    got = await download(url, dest, progress);
  } catch (err) {
    got = { ok: false, error: String((err && err.message) || err) };
  }
  if (!got || !got.ok)
    return {
      ok: false,
      version,
      url,
      reason: got?.reason || "download_failed",
      status: got && got.status,
      line: `I could not fetch the ${version} installer from GitHub just now. The link is ${url} if you want it by hand.`,
    };
  return {
    ok: true,
    version,
    url,
    path: dest,
    bytes: got.bytes,
    line: line(got.bytes),
  };
}

module.exports = {
  setupName,
  record,
  previous,
  read,
  installerUrl,
  installerPath,
  kept,
  keep,
  prepare,
  fetchInstaller,
};
