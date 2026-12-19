// A small queue of tasks Shadow works through on its own.
// File-backed so a restart does not lose what he asked for.
const fs = require("node:fs");
const path = require("node:path");

class Queue {
  constructor({ file, clock = Date.now }) {
    this.file = file;
    this.clock = clock;
    this.items = [];
    this.running = null;
    this.load();
  }

  load() {
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, "utf8"));
      this.items = Array.isArray(saved.items) ? saved.items : [];
      this.running = saved.running ?? null;
    } catch {
      this.items = [];
      this.running = null;
    }
    // A task that was running when the app stopped is not retried blindly: it
    // goes back to waiting so it can be seen and started again.
    if (this.running) {
      const back = this.items.find((item) => item.id === this.running);
      if (back) back.status = "waiting";
      this.running = null;
    }
    return this;
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(
        this.file,
        JSON.stringify({ items: this.items, running: this.running }, null, 2),
      );
    } catch {}
  }

  add(text) {
    const clean = String(text || "").trim();
    if (!clean) return null;
    const item = {
      id: "t" + this.clock() + "-" + (this.items.length + 1),
      text: clean,
      status: "waiting",
      added: this.clock(),
    };
    this.items.push(item);
    this.save();
    return item;
  }

  get size() {
    return this.items.filter((item) => item.status === "waiting").length;
  }

  // The next task, marked as running so a second loop cannot take it too.
  take() {
    if (this.running) return null;
    const next = this.items.find((item) => item.status === "waiting");
    if (!next) return null;
    next.status = "running";
    this.running = next.id;
    this.save();
    return next;
  }

  done(id, result = "") {
    const item = this.items.find((entry) => entry.id === id);
    if (item) {
      item.status = "done";
      item.result = String(result || "").slice(0, 500);
      item.finished = this.clock();
    }
    if (this.running === id) this.running = null;
    this.save();
  }

  fail(id, reason = "") {
    const item = this.items.find((entry) => entry.id === id);
    if (item) {
      item.status = "failed";
      item.result = String(reason || "").slice(0, 500);
      item.finished = this.clock();
    }
    if (this.running === id) this.running = null;
    this.save();
  }

  // The stop switch: nothing new starts, and what was waiting is dropped.
  stop() {
    for (const item of this.items)
      if (item.status === "waiting") item.status = "cancelled";
    if (this.running) {
      const item = this.items.find((entry) => entry.id === this.running);
      if (item) item.status = "cancelled";
      this.running = null;
    }
    this.save();
  }

  clear() {
    this.items = [];
    this.running = null;
    this.save();
  }
}

// A queued task runs while he is doing something else, so its end has to be
// said out loud: what finished, and whether it finished.
function notice(task, ok, reason = "") {
  const what = String(task?.text || "").trim().slice(0, 60) || "Task";
  if (ok) return "Background done: " + what;
  const why = String(reason || "").trim().slice(0, 80);
  return "Background failed: " + what + (why ? " (" + why + ")" : "");
}

module.exports = { Queue, notice };
