// Sign-in tokens for services he connects, kept the way memory is kept: sealed
// with the key Windows already holds, in a file that is only his. A token is
// never printed, never sent back to the model, and never written to a log.
const fs = require("node:fs");
const path = require("node:path");

const MAX_TOKEN = 8000;

class Tokens {
  // cipher: { seal(text), open(sealed) } from the machine's key store, or null
  // when this machine has none. Without one nothing is stored: a token in a
  // plain file is worse than no token at all.
  constructor({ file, cipher = null, clock = Date.now }) {
    this.file = file;
    this.cipher = cipher;
    this.clock = clock;
    this.cache = null;
  }

  get available() {
    return Boolean(this.cipher);
  }

  read() {
    if (this.cache) return this.cache;
    const empty = { version: 1, items: {} };
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      this.cache = data && data.items ? data : empty;
    } catch {
      this.cache = empty;
    }
    return this.cache;
  }

  save(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = this.file + ".new";
    fs.writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(temp, this.file);
    this.cache = data;
  }

  // The name of the service is kept as he says it, so "college portal" is the
  // name he looks for later.
  set(service, token, meta = {}) {
    const name = clean(service);
    const value = String(token || "").trim();
    if (!value) throw Error("That token is empty.");
    if (value.length > MAX_TOKEN) throw Error("That token is too long to store.");
    if (!this.cipher)
      throw Error(
        "This PC's key store is locked, so I will not write a token to a plain file.",
      );
    const data = this.read();
    data.items[name] = {
      sealed: this.cipher.seal(value),
      at: this.clock(),
      note: String(meta.note || "").slice(0, 200),
      kind: String(meta.kind || "token").slice(0, 40),
    };
    this.save(data);
    return { service: name, at: data.items[name].at };
  }

  // The value, for the one call that needs it. Never returned to the model.
  get(service) {
    const item = this.read().items[clean(service)];
    if (!item || !this.cipher) return null;
    try {
      return this.cipher.open(item.sealed);
    } catch {
      return null;
    }
  }

  has(service) {
    return Boolean(this.read().items[clean(service)]);
  }

  // Names and dates only: a list of what is connected, with no secrets in it.
  list() {
    return Object.entries(this.read().items).map(([service, item]) => ({
      service,
      at: item.at,
      note: item.note || "",
      kind: item.kind || "token",
    }));
  }

  remove(service) {
    const name = clean(service);
    const data = this.read();
    if (!data.items[name]) return false;
    delete data.items[name];
    this.save(data);
    return true;
  }
}

function clean(service) {
  const name = String(service || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .slice(0, 60);
  if (!name) throw Error("Name the service the token belongs to.");
  return name;
}

module.exports = { Tokens };
