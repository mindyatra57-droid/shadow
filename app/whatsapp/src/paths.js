"use strict";
// Every file this module writes lives in one folder on the user's own machine:
// the Shadow data folder. Nothing is uploaded, and no credential leaves it.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function defaultDataDir() {
  if (process.env.SHADOW_WHATSAPP_DIR) return process.env.SHADOW_WHATSAPP_DIR;
  const base =
    process.env.APPDATA ||
    (process.platform === "darwin"
      ? path.join(os.homedir(), "Library", "Application Support")
      : path.join(os.homedir(), ".config"));
  return path.join(base, "Shadow", "whatsapp");
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function paths(dataDir) {
  const root = ensureDir(dataDir || defaultDataDir());
  return {
    root,
    session: path.join(root, "session"),
    state: path.join(root, "state.json"),
    qr: path.join(root, "qr.png"),
  };
}

module.exports = { defaultDataDir, ensureDir, paths };
