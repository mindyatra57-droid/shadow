// What the owner panel shows: which copies of this build have run, what broke,
// and every try at the owner gate, right or wrong.
//
// Device and tamper records only. Never a message, a file, a window title, a
// screenshot or anything he said: the panel says that in as many words, so
// nobody has to take it on trust.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const EMPTY = () => ({ version: 1, devices: [], errors: [], attempts: [] });

function file(dir) {
  return path.join(dir, "owner-log.json");
}

function read(dir) {
  try {
    const data = JSON.parse(fs.readFileSync(file(dir), "utf8"));
    return {
      version: 1,
      devices: Array.isArray(data?.devices) ? data.devices : [],
      errors: Array.isArray(data?.errors) ? data.errors : [],
      attempts: Array.isArray(data?.attempts) ? data.attempts : [],
    };
  } catch {
    return EMPTY();
  }
}

function write(dir, data) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file(dir), JSON.stringify(data, null, 1), { mode: 0o600 });
  } catch {}
  return data;
}

// One id for this copy, made once and kept. Not a person and not a machine
// name: a random string that says "this install".
function deviceId(dir) {
  const data = read(dir);
  const known = data.devices[0]?.id;
  if (known) return known;
  return crypto.randomUUID();
}

// This copy ran. First and last seen, and which version it is running now.
function seen(dir, { version = "" } = {}) {
  const data = read(dir);
  const id = data.devices[0]?.id || crypto.randomUUID();
  const now = new Date().toISOString();
  const existing = data.devices.find((one) => one.id === id);
  if (existing) {
    existing.lastSeen = now;
    existing.version = version || existing.version;
    existing.runs = (existing.runs || 1) + 1;
  } else
    data.devices.unshift({
      id,
      version,
      firstSeen: now,
      lastSeen: now,
      runs: 1,
    });
  return write(dir, data);
}

// A try at the gate. The password itself is never kept: only whether it was
// right, and when.
function attempt(dir, { ok = false, version = "" } = {}) {
  const data = read(dir);
  data.attempts.unshift({ at: new Date().toISOString(), ok: ok === true, version });
  data.attempts = data.attempts.slice(0, 200);
  return write(dir, data);
}

// Something broke. The same text the error card shows, cut to fit.
function error(dir, { kind = "", text = "" } = {}) {
  const data = read(dir);
  data.errors.unshift({
    at: new Date().toISOString(),
    kind: String(kind).slice(0, 40),
    text: String(text).replace(/\s+/g, " ").slice(0, 600),
  });
  data.errors = data.errors.slice(0, 100);
  return write(dir, data);
}

module.exports = { read, seen, attempt, error, deviceId, file };
