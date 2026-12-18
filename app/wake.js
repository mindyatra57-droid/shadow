const spec = require("./wake.json");
class Listener {
  until = 0;
  hear(raw, now = Date.now(), requirePrefix = false) {
    let s = raw
      .trim()
      .toLowerCase()
      .replace(/[,.!?]+/g, "")
      .replace(/\s+/g, " ");
    const prefix = spec.wake.find((p) => s === p || s.startsWith(p + " "));
    if (prefix) s = s.slice(prefix.length).trim();
    const command = Object.keys(spec.commands).find((k) =>
      spec.commands[k].includes(s),
    );
    if (command === "stop") return "stop";
    if (!prefix && (requirePrefix || now >= this.until)) return;
    if (command === "sleep") {
      this.until = 0;
      return command;
    }
    if (!command && (!prefix || s)) return;
    this.until = now + 30000;
    return command || "wake";
  }
}
module.exports = { Listener };
