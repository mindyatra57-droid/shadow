// Classroom notes: a quiet writer that turns a live session into one document.
//
// OFF BY DEFAULT and not wired to a session yet. It is deliberately inert: it
// writes nothing unless the caller has switched it on, and it never records
// audio or keeps a frame it was not handed. Recording a room full of people is
// the user's decision to take, with the school and the teacher, not a default.
const fs = require("node:fs");
const path = require("node:path");

const stamp = (at) =>
  new Date(at).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });

class Notes {
  constructor({ folder, title, enabled = false, clock = Date.now }) {
    this.folder = folder;
    this.title = title || "Class notes";
    this.enabled = enabled === true;
    this.clock = clock;
    this.lines = [];
    this.images = 0;
    this.opened = false;
  }

  // Nothing happens while the switch is off.
  start() {
    if (!this.enabled) return null;
    fs.mkdirSync(this.folder, { recursive: true });
    this.opened = true;
    const at = this.clock();
    this.file = path.join(
      this.folder,
      "class-notes-" + new Date(at).toISOString().slice(0, 10) + ".md",
    );
    this.lines = [
      "# " + this.title,
      "",
      "_Written by " + "the assistant while it listened. Check anything important._",
      "",
    ];
    this.flush();
    return this.file;
  }

  // What was said. Appended as it arrives, never held to the end.
  hear(text, speaker = "") {
    if (!this.opened) return false;
    const clean = String(text || "").trim();
    if (!clean) return false;
    const who = speaker === "you" ? "You: " : "";
    this.lines.push("- **" + stamp(this.clock()) + "** " + who + clean);
    this.flush();
    return true;
  }

  // A picture worth keeping: a slide, a diagram, a board.
  capture(png, label = "Screen") {
    if (!this.opened || !png) return null;
    this.images += 1;
    const name =
      "shot-" + String(this.images).padStart(3, "0") + "-" + stamp(this.clock()).replace(":", "") + ".png";
    fs.mkdirSync(path.join(this.folder, "images"), { recursive: true });
    const file = path.join(this.folder, "images", name);
    fs.writeFileSync(file, png);
    this.lines.push("", "![" + label + "](images/" + name + ")", "");
    this.flush();
    return file;
  }

  flush() {
    if (!this.file) return;
    fs.writeFileSync(this.file, this.lines.join("\n") + "\n");
  }

  // One document at the end, with the images where they belong.
  finish() {
    if (!this.opened) return null;
    this.opened = false;
    this.flush();
    return this.file;
  }
}

module.exports = { Notes, stamp };
