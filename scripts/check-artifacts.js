// Can the two new paths be talked into installing something they cannot
// authenticate? Every check here tries to make them do exactly that.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const brand = require("../app/brand-data");
const { findUpdate, verifyManifest, Updates } = require("../app/updates");
const selfUpdate = require("../app/self-update");

const repo = /^([^/\s]+\/[^/\s]+)$/.exec(brand.repo || "");
const results = {};

// 1. The feed is his repository, and only his.
results.repo = repo ? repo[1] : "";
// The feed itself is proved below by reading the address the updater hands to
// the engine. A string built here and then searched for its own contents would
// have been true whatever the app did.

// 2. A release from anywhere else, or a name that is not the pinned file, is
// not offered. Nothing in a release payload can name the URL.
const foreign = [
  {
    tag_name: "v9.9.9",
    draft: false,
    prerelease: false,
    assets: [
      { name: "Shadow-9.9.9-win-x64-Setup.exe", state: "uploaded" },
      { name: "latest.yml", state: "uploaded" },
    ],
  },
];
results.offeredForeign = findUpdate(foreign, "1.4.4", "win32", "x64") || null;
const draft = [{ ...foreign[0], draft: true }];
const pre = [{ ...foreign[0], prerelease: true }];
results.offeredDraft = findUpdate(draft, "1.4.4", "win32", "x64") || null;
results.offeredPrerelease = findUpdate(pre, "1.4.4", "win32", "x64") || null;
const wrongName = [
  { ...foreign[0], assets: [{ name: "setup.exe", state: "uploaded" }, { name: "latest.yml", state: "uploaded" }] },
];
results.offeredWrongName = findUpdate(wrongName, "1.4.4", "win32", "x64") || null;

// 3. A manifest that does not describe the exact file, or whose hash is not a
// sha512, is refused before anything is downloaded.
const target = { version: "9.9.9", file: "Shadow-9.9.9-win-x64-Setup.exe" };
const bad = {
  wrongVersion: { version: "9.9.8", files: [{ url: target.file, sha512: "a".repeat(86) + "==" }] },
  missingFile: { version: "9.9.9", files: [{ url: "other.exe", sha512: "a".repeat(86) + "==" }] },
  shortHash: { version: "9.9.9", files: [{ url: target.file, sha512: "abc" }] },
  extraFile: {
    version: "9.9.9",
    files: [
      { url: target.file, sha512: "a".repeat(86) + "==" },
      { url: "evil.exe", sha512: "a".repeat(86) + "==" },
    ],
  },
  noFiles: { version: "9.9.9" },
};
results.manifestRefused = Object.fromEntries(
  Object.entries(bad).map(([name, info]) => {
    try {
      verifyManifest(info, target);
      return [name, false];
    } catch {
      return [name, true];
    }
  }),
);
try {
  verifyManifest(
    { version: "9.9.9", files: [{ url: target.file, sha512: "a".repeat(86) + "==" }] },
    target,
  );
  results.manifestAcceptsGood = true;
} catch {
  results.manifestAcceptsGood = false;
}

// 4. The updater fails closed when the catalog cannot be read, and never
// reaches an install.
const madeUpdater = (request) =>
  new Updates({
    app: { getVersion: () => "1.4.4", isPackaged: true, getPath: () => os.tmpdir() },
    shell: { openExternal: async () => {} },
    Notification: { isSupported: () => false },
    busy: () => false,
    beforeRestart: () => {
      results.restarted = true;
    },
    request,
  });
(async () => {
  const offline = madeUpdater(async () => {
    throw Error("no network");
  });
  results.offlineAnswer = await offline.ownerAutoInstall();
  const garbage = madeUpdater(async () => ({ ok: true, json: async () => ({ nope: true }) }));
  results.garbageAnswer = await garbage.ownerAutoInstall();
  const refused = madeUpdater(async () => ({ ok: false, json: async () => [] }));
  results.refusedAnswer = await refused.ownerAutoInstall();
  results.installedOnFailure = results.restarted === true;

  // 4b. The address a download comes from is built from his repository and the
  // version, never taken from the release payload.
  let feedUrl = "";
  const engine = () => ({
    on: () => {},
    setFeedURL: (feed) => {
      feedUrl = feed.url;
    },
    checkForUpdates: async () => ({
      isUpdateAvailable: true,
      updateInfo: {
        version: "9.9.9",
        files: [{ url: target.file, sha512: "a".repeat(86) + "==" }],
      },
    }),
    downloadUpdate: async () => {},
  });
  const downloading = madeUpdater(async () => ({ ok: true, json: async () => [] }));
  downloading.engine = engine;
  await downloading.download({ version: "9.9.9", file: target.file, automatic: true });
  results.feedUrl = feedUrl;
  results.downloadUrlPinned =
    feedUrl ===
      "https://github.com/" + (repo ? repo[1] : "") + "/releases/download/v9.9.9/";

  // 5. A fix bundle has to prove itself, and a failed one has to leave nothing.
  const run = async (name, bundle) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-artifact-"));
    const appDir = path.join(dir, "app");
    fs.mkdirSync(appDir, { recursive: true });
    fs.writeFileSync(path.join(appDir, "keep.js"), "module.exports = 1;\n");
    let answer;
    try {
      answer = await selfUpdate.update({
        appDir,
        backupDir: path.join(dir, "backups"),
        bundle,
        version: "1.4.4",
        ownerMode: true,
      });
    } catch (error) {
      // A bundle that cannot be read is refused by throwing, before anything
      // is written; the caller turns that into a sentence.
      answer = {
        ok: false,
        rolledBack: false,
        problems: [{ step: "parse", reason: String(error?.message || error) }],
      };
    }
    return {
      name,
      ok: answer.ok,
      rolledBack: answer.rolledBack,
      problems: (answer.problems || []).map((one) => one.step),
      keep: fs.readFileSync(path.join(appDir, "keep.js"), "utf8").trim(),
      addedLeftBehind: fs.existsSync(path.join(appDir, "added.js")),
    };
  };
  const escape = await run("escape", { files: [{ path: "../outside.js", text: "x" }] });
  const empty = await run("empty", { files: [] });
  const broken = await run("broken", {
    files: [
      { path: "keep.js", text: "module.exports = 2;\n" },
      { path: "added.js", text: "function broken( { return 1\n" },
    ],
  });
  const good = await run("good", {
    files: [
      { path: "keep.js", text: "module.exports = 3;\n" },
      { path: "added.js", text: "module.exports = 4;\n" },
    ],
  });
  results.bundles = [escape, empty, broken, good];
  results.escapeRefused = escape.ok === false && escape.keep === "module.exports = 1;";
  results.brokenRolledBack =
    broken.ok === false &&
    broken.rolledBack === true &&
    broken.keep === "module.exports = 1;" &&
    broken.addedLeftBehind === false;
  results.goodApplied = good.ok === true && good.keep === "module.exports = 3;";

  console.log("AUDIT-JSON " + JSON.stringify(results));
})();
