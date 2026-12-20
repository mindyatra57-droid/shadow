// The three apps Shadow runs itself, behind one function.
//
// Shadow Files, Shadow Terminal and Shadow Editor are windows of their own, and
// each of them can be driven by name. This is the one place that turns a step
// from the model into a call on the right window and turns the answer back into
// one sentence, so the rest of the app needs one branch for all three.
//
// Every action reports what happened. A step that could not be done throws, so
// it is never reported as done; a step that is waiting for the person says so
// in words instead of pretending it finished.
const ACTIONS = new Set(["explorer", "terminal", "editor"]);

function moduleFor(action, modules = {}) {
  if (modules[action]) return modules[action];
  if (action === "explorer") return require("./explorer-window");
  if (action === "terminal") return require("./terminal-window");
  if (action === "editor") return require("./editor-window");
  throw Error("There is no app called " + action + ".");
}

function listing(answer) {
  const view = answer && answer.listing;
  return view || null;
}

// What to say when an app has been asked for something and has not finished it.
function waiting(answer, what) {
  return (
    what +
    " I asked first: " +
    String((answer && answer.question) || "confirm it in the window") +
    " Nothing has run yet."
  );
}

function need(answer) {
  if (answer && answer.ok === false) throw Error(answer.reason || "That did not work.");
  return answer || {};
}

async function driveExplorer(app, op, step) {
  const path = step.path || step.text || "";
  if (op === "open" || op === "list") {
    const answer = need(await app.handle({ act: op === "list" ? "list" : "open", path: step.path }));
    const view = listing(answer);
    if (!view) return "Opened the file explorer.";
    return (
      "Files is open in " +
      view.dir +
      ": " +
      view.summary +
      (view.showing && view.showing.length ? " Showing " + view.showing.length + "." : "")
    );
  }
  if (op === "up" || op === "home") {
    const answer = need(await app.handle({ act: op }));
    const view = listing(answer);
    return view ? "Files is in " + view.dir + ": " + view.summary : "Moved to " + op + ".";
  }
  if (op === "openFile") {
    const answer = await app.handle({ act: "openFile", path });
    need(answer);
    if (answer.waiting)
      return waiting(answer, "Open " + String(path || "it").split(/[\\/]/).pop() + ".");
    return answer.text || "Opened it in its own app.";
  }
  if (op === "copy" || op === "cut") {
    const answer = need(await app.handle({ act: op, path }));
    return (
      (op === "cut" ? "Cut " : "Copied ") +
      answer.copied +
      (op === "cut" ? ". It moves when you paste it." : ". Paste it where you want it.")
    );
  }
  if (op === "paste") {
    const answer = need(await app.handle({ act: "paste", path: step.path }));
    return answer.text || "Pasted.";
  }
  if (op === "rename") {
    const answer = need(await app.handle({ act: "rename", path, text: step.text }));
    return answer.text || "Renamed.";
  }
  if (op === "newFolder") {
    const answer = need(await app.handle({ act: "newFolder", text: step.text || step.name }));
    return answer.text || "Made the folder.";
  }
  if (op === "delete") {
    const answer = await app.handle({ act: "delete", path, permanent: step.permanent === true });
    need(answer);
    if (answer.waiting) return waiting(answer, "Delete " + (path ? path.split(/[\\/]/).pop() : "it") + ".");
    return answer.text || "Deleted.";
  }
  if (op === "search") {
    const answer = need(await app.handle({ act: "search", text: step.text }));
    return answer.showing + " of " + (listing(answer)?.rows.length || 0) + ' match "' + step.text + '".';
  }
  if (op === "sort") {
    const answer = need(await app.handle({ act: "sort", text: step.text }));
    const by = answer.sort.by;
    const backwards = answer.sort.dir === -1;
    const how = { name: "Z to A", size: "largest first", when: "newest first", kind: "by type" };
    return "Sorted by " + by + (backwards ? ", " + how[by] + "." : ".");
  }
  if (op === "close") {
    need(await app.handle({ act: "close" }));
    return "Closed the file explorer.";
  }
  throw Error("Say what to do with the files: open, list, up, home, openFile, copy, cut, paste, rename, newFolder, delete, search, sort or close.");
}

async function driveTerminal(app, op, step) {
  const command = step.command || step.text || "";
  if (op === "open") {
    const answer = need(await app.handle({ act: "open", path: step.path }));
    return answer.text || "Terminal open.";
  }
  if (op === "run") {
    const answer = await app.handle({ act: "run", command });
    if (answer && answer.ok === false && answer.code === undefined)
      throw Error(answer.reason || "That did not work.");
    if (answer.waiting) return waiting(answer, "Run " + command + ".");
    const output = String(answer.output || "").trim();
    const head = output ? output.split("\n").slice(-12).join("\n") : "";
    // A command that was stopped, or that ran out of time, did not fail: it
    // ended because someone ended it, and saying "failed" would be wrong.
    const lead = answer.ok ? "Ran " : answer.stopped ? "Stopped " : "Failed: ";
    return (
      lead +
      command +
      ". " +
      answer.text +
      (head ? "\n" + head.slice(0, 1500) : "")
    );
  }
  if (op === "stop") {
    const answer = need(await app.handle({ act: "stop" }));
    return answer.text || "Stopped.";
  }
  if (op === "clear") {
    need(await app.handle({ act: "clear" }));
    return "Cleared the terminal.";
  }
  if (op === "cd") {
    const answer = need(await app.handle({ act: "cd", path: step.path || step.text }));
    return answer.text || "Moved the terminal.";
  }
  if (op === "close") {
    need(await app.handle({ act: "close" }));
    return "Closed the terminal.";
  }
  throw Error("Say what to do in the terminal: open, run, stop, clear, cd or close.");
}

async function driveEditor(app, op, step) {
  if (op === "open") {
    const answer = need(await app.handle({ act: "open", path: step.path || step.text }));
    return (
      "Opened " +
      answer.name +
      ": " +
      answer.lines +
      " lines of " +
      answer.language +
      "."
    );
  }
  if (op === "save") {
    const answer = need(await app.handle({ act: "save", text: step.text, overwrite: step.overwrite === true }));
    return answer.text || "Saved.";
  }
  if (op === "insert" || op === "setText") {
    const answer = need(await app.handle({ act: op, text: step.text }));
    return op === "insert"
      ? "Typed " + String(step.text || "").split("\n").length + " line(s) into the editor."
      : "Replaced the text in the editor.";
  }
  if (op === "find") {
    const answer = need(await app.handle({ act: "find", text: step.text }));
    return answer.count
      ? answer.count + ' match(es) for "' + step.text + '", at line ' + answer.line + "."
      : 'Nothing in this file matches "' + step.text + '".';
  }
  if (op === "reload") {
    const answer = need(await app.handle({ act: "reload" }));
    return "Reloaded " + answer.name + " from disk.";
  }
  if (op === "close") {
    need(await app.handle({ act: "close" }));
    return "Closed the editor.";
  }
  throw Error("Say what to do in the editor: open, save, insert, setText, find, reload or close.");
}

const DEFAULTS = { explorer: "open", terminal: "open", editor: "open" };

async function execute(action, step = {}, modules = {}) {
  if (!ACTIONS.has(action)) throw Error("There is no app called " + action + ".");
  const app = moduleFor(action, modules);
  const op = String(step.op || DEFAULTS[action] || "open");
  if (action === "explorer") return driveExplorer(app, op, step);
  if (action === "terminal") return driveTerminal(app, op, step);
  return driveEditor(app, op, step);
}

module.exports = { ACTIONS, execute };
