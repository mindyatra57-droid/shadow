// Going back one version.
//
// Every start records the version it is running as, so the app knows what it
// was before the last update. Rolling back fetches that version's own
// installer from GitHub and runs it: the file that was installed the first
// time, not a patched copy of the current one. If that release is gone, it
// says so instead of pretending.
const fs = require("node:fs");
const path = require("node:path");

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

function installerUrl(repo, version) {
  return `https://github.com/${repo}/releases/download/v${version}/Shadow-Windows-Setup.exe`;
}

async function fetchInstaller(url, dest) {
  const answer = await fetch(url, { redirect: "follow" });
  if (!answer.ok) return { ok: false, status: answer.status };
  const bytes = Buffer.from(await answer.arrayBuffer());
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, bytes);
  return { ok: true, path: dest, bytes: bytes.length };
}

// Downloads the older installer and hands it to the caller to run. It never
// runs anything itself: starting an installer is a person's decision.
async function prepare({
  userData,
  repo,
  current,
  target,
  download = fetchInstaller,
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
  const dest = path.join(userData, "rollback", `Shadow-${version}-Setup.exe`);
  let got;
  try {
    got = await download(url, dest);
  } catch (err) {
    got = { ok: false, error: String((err && err.message) || err) };
  }
  if (!got || !got.ok)
    return {
      ok: false,
      version,
      url,
      reason: "download_failed",
      status: got && got.status,
      line: `I could not fetch the ${version} installer from GitHub just now. The link is ${url} if you want it by hand.`,
    };
  return {
    ok: true,
    version,
    url,
    path: dest,
    bytes: got.bytes,
    line: `Got the ${version} installer. Running it puts ${version} back over ${current}; your settings and key stay as they are. Say "roll back now" and I run it.`,
  };
}

module.exports = { record, previous, read, installerUrl, prepare, fetchInstaller };
