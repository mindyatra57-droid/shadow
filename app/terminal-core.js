// The terminal's head, with no window and no shell in it: which commands ask
// first, what a prompt looks like, how much output is kept, and how a command
// is reported when it ends. The window runs what this allows; a test can check
// the rule without running anything.

// Commands that change or destroy something, or reach outside this machine.
// Each one says why in words a person can weigh, because "this command deletes
// files" is a question someone can answer and "risky command" is not.
const RISKY = [
  { pattern: /\brm\b|\brmdir\b|\bdel\b|\berase\b|remove-item|\bunlink\b|\btrash\b/i, why: "deletes files" },
  { pattern: /\bformat\b|diskpart|mkfs|\bdd\s+if=|\bclean\b/i, why: "formats or wipes a disk" },
  { pattern: /\breg\s+delete\b|\bnet\s+user\b|\bset-executionpolicy\b|\bicacls\b|\btakeown\b|\bchmod\b|\bchown\b/i, why: "changes who is allowed to do what" },
  { pattern: /\bshutdown\b|stop-computer|restart-computer|\breboot\b|\bhalt\b/i, why: "shuts down or restarts the PC" },
  { pattern: /invoke-expression|\biex\b|\|\s*(?:sh|bash|zsh|powershell|pwsh)\b|curl[^|]*\|\s*(?:sh|bash)|iwr[^|]*\|\s*iex/i, why: "runs code it downloads" },
  { pattern: /\bgit\s+push\s+(?:--force|-f)\b|\bgit\s+reset\s+--hard\b|\bgit\s+clean\s+-[a-z]*f/i, why: "throws away work that is not saved anywhere else" },
  { pattern: /\bnpm\s+publish\b|\bpip\s+install\b|\bnpm\s+(?:i|install)\s+-g\b|\bwinget\s+uninstall\b|\bchoco\s+install\b/i, why: "installs or publishes software" },
  { pattern: />\s*[A-Za-z]:\\|>\s*\/(?:etc|usr|bin|var|boot)\//i, why: "writes outside your own folders" },
  { pattern: /\btaskkill\b|\bkillall\b|\bkill\s+-9\b|stop-process/i, why: "stops other programs" },
  { pattern: /\bmv\s+\/|\bmove\s+[A-Za-z]:\\/i, why: "moves files across the disk" },
  // A command hidden in an encoded string is still the command it hides.
  { pattern: /(?:powershell|pwsh)[^\n]*\s-(?:e|ec|enc|enco|encod|encode|encodedcommand)\b/i, why: "runs code it was handed in a coded form" },
  { pattern: /\bvssadmin\b[^\n]*\bdelete\b|\bwbadmin\b[^\n]*\bdelete\b|\bwevtutil\b[^\n]*\bcl\b/i, why: "erases backups or the record of what happened" },
  { pattern: /\bbcdedit\b|\bbootrec\b|\bbootsect\b/i, why: "changes how the PC starts" },
  { pattern: /\bcipher\b[^\n]*\/w|cipher\s+\/w/i, why: "wipes free space on the disk" },
  { pattern: /\bsc\s+(?:stop|delete|config)\b|\bnet\s+stop\b|\bservice\s+\w+\s+stop\b/i, why: "stops a service, including the one that guards this PC" },
  { pattern: /\bnetsh\s+(?:advfirewall|firewall)\b|\bSet-MpPreference\b|\bAdd-MpPreference\b/i, why: "changes the firewall or the virus guard" },
  { pattern: /\bschtasks\b[^\n]*\/create|\bRegister-ScheduledTask\b/i, why: "makes something run by itself later" },
  { pattern: /\bwmic\b|\bGet-WmiObject\b/i, why: "reaches deep into this PC's settings" },
  { pattern: /\battrib\s+[^\n]*[+-][sh]|\bicacls\b[^\n]*\/grant/i, why: "hides a file or changes who may open it" },
];

// The words that make a command run something else, or run in another folder.
// These are not refused; they are the reason the panel shows the whole line
// before it runs, so a hidden second command is visible.
const CHAINED = /(?:&&|\|\||;|\||\$\(|`)/;

function classify(command) {
  const text = String(command || "");
  const reasons = [];
  for (const rule of RISKY)
    if (rule.pattern.test(text) && !reasons.includes(rule.why)) reasons.push(rule.why);
  return {
    risky: reasons.length > 0,
    reasons,
    chained: CHAINED.test(text),
  };
}

// The question a person answers before a command that changes something runs.
function questionFor(classification, command) {
  const reasons = (classification && classification.reasons) || [];
  if (!reasons.length) return "";
  const list =
    reasons.length === 1
      ? reasons[0]
      : reasons.slice(0, -1).join(", ") + " and " + reasons[reasons.length - 1];
  return "This command " + list + ". Run it?";
}

// A terminal shows the end of a long output, not the beginning: the last lines
// are the ones with the answer in them.
function trimToTail(text, max = 200_000) {
  const body = String(text ?? "");
  if (body.length <= max) return { text: body, trimmed: 0 };
  const cut = body.length - max;
  return { text: body.slice(cut), trimmed: cut };
}

// Colour codes are for a terminal that draws them. This one shows text, so
// they are taken out instead of showing up as [32m.
function stripAnsi(text) {
  const plain = String(text ?? "")
    // CSI, including colours, cursor moves and clears.
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
    // OSC, which usually carries the window title.
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, "")
    .replace(/\u001b[@-Z\\-_]/g, "");
  // A carriage return redraws the line it is on, which is how a progress bar
  // works. What was drawn last is what a person would see.
  return plain
    .split("\n")
    .map((line) =>
      line.includes("\r") ? line.slice(line.lastIndexOf("\r") + 1) : line,
    )
    .join("\n");
}

// How a finished command reads in the panel and in the reply.
function statusLine({ code = 0, ms = 0, timedOut = false, stopped = false } = {}) {
  const seconds = Math.max(0, Number(ms) || 0) / 1000;
  const time = seconds < 10 ? seconds.toFixed(1) : String(Math.round(seconds));
  if (timedOut) return "Stopped after " + time + " s: it was taking too long.";
  if (stopped) return "Stopped after " + time + " s.";
  if (code === 0) return "Done in " + time + " s.";
  return "Exit code " + code + " after " + time + " s.";
}

// The prompt in front of the box: the folder, shortened to ~ when it is the
// home folder, and a > on Windows or a $ everywhere else.
function promptFor({ cwd = "", home = "", platform = "linux", shell = "" } = {}) {
  let where = String(cwd || "");
  // The home folder counts only as a whole folder. "C:\Users\Dan" is not the
  // home of "C:\Users\Daniel", and shortening it there shows a folder that
  // does not exist.
  const base = String(home || "").toLowerCase();
  const lower = where.toLowerCase();
  if (
    base &&
    (lower === base || lower.startsWith(base + "/") || lower.startsWith(base + "\\"))
  ) {
    const rest = where.slice(base.length).replace(/^[\\/]+/, "");
    where = rest ? "~/" + rest : "~";
  }
  if (!where) return platform === "win32" ? ">" : "$";
  if (platform === "win32" || /powershell|cmd/i.test(shell)) return where + ">";
  return where + " $";
}

// The history a person walks with the up arrow, newest last, with no repeats
// next to each other.
function historyAdd(history, command, limit = 200) {
  const text = String(command || "").trim();
  const list = Array.isArray(history) ? history.slice() : [];
  if (!text) return list;
  if (list[list.length - 1] !== text) list.push(text);
  return list.slice(-Math.max(1, limit));
}

// Where the up and down arrows land. -1 means the line being typed, which is
// kept so pressing down at the end brings it back.
function historyStep(history, index, delta, draft = "") {
  const list = Array.isArray(history) ? history : [];
  if (!list.length) return { index: -1, text: String(draft || "") };
  const at = Number.isInteger(index) ? index : -1;
  // From the line being typed, up goes to the newest command and down stays.
  if (at === -1)
    return delta < 0
      ? { index: list.length - 1, text: list[list.length - 1] }
      : { index: -1, text: String(draft || "") };
  const next = at + delta;
  if (next < 0) return { index: 0, text: list[0] };
  if (next >= list.length) return { index: -1, text: String(draft || "") };
  return { index: next, text: list[next] };
}

const api = {
  RISKY,
  classify,
  questionFor,
  trimToTail,
  stripAnsi,
  statusLine,
  promptFor,
  historyAdd,
  historyStep,
};

// The same object in the page and in a test.
if (typeof window !== "undefined") window.TerminalCore = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
