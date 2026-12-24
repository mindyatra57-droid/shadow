// Shadow Terminal, opened as a window and driven by name.
//
// It runs one command at a time, shows what it printed, and stops when told.
// A command that deletes, formats, installs, publishes or changes who may do
// what does not run from a request: the window asks, and the person's click is
// the answer. Shadow cannot approve its own command, which is the point.
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const core = require("./terminal-core");
const system = require("./system");
const brand = require("./brand-data");

const MAX_OUTPUT = 400_000;
const TIMEOUT_MS = 120_000;

let win = null;
let wired = false;
let electron = null;

function host() {
  if (!electron) electron = require("electron");
  return electron;
}

function home() {
  try {
    return host().app.getPath("home");
  } catch {
    return os.homedir();
  }
}

const state = {
  cwd: "",
  output: "",
  running: false,
  pending: null,
  history: [],
  status: "",
  last: null,
};

function reset() {
  state.cwd = "";
  state.output = "";
  state.running = false;
  state.pending = null;
  state.history = [];
  state.status = "";
  state.last = null;
}

let child = null;
let stopping = false;

function shellName() {
  return process.platform === "win32" ? "powershell" : "sh";
}

function view() {
  return {
    cwd: state.cwd || home(),
    prompt: core.promptFor({
      cwd: state.cwd || home(),
      home: home(),
      platform: process.platform,
      shell: shellName(),
    }),
    // The page keeps its own copy from the stream; a listing carries the tail
    // so a call never ships a megabyte of output.
    output: core.trimToTail(state.output, 60_000).text,
    running: state.running,
    pending: state.pending,
    status: state.status,
    history: state.history.slice(-50),
    shell: shellName(),
  };
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function append(text) {
  const next = state.output + String(text ?? "");
  const kept = core.trimToTail(next, MAX_OUTPUT);
  state.output = kept.text;
  return kept;
}

// One command, its output as it arrives, and nothing left running behind it.
function runNow(command) {
  return new Promise((resolve) => {
    const started = Date.now();
    const windows = process.platform === "win32";
    const args = windows
      ? ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command]
      : ["-lc", command];
    let settled = false;
    let timedOut = false;
    stopping = false;

    append("\n" + core.promptFor({ cwd: state.cwd || home(), home: home(), platform: process.platform, shell: shellName() }) + " " + command + "\n");
    state.running = true;
    send("terminal:state", view());

    const finish = (code, error) => {
      if (settled) return;
      settled = true;
      state.running = false;
      child = null;
      const ms = Date.now() - started;
      if (error) append("\n" + error.message + "\n");
      const stopped = stopping && !timedOut;
      const status = core.statusLine({ code, ms, timedOut, stopped });
      append("\n" + status + "\n");
      state.status = status;
      state.last = { command, code, ms, timedOut, stopped };
      send("terminal:done", { ...view(), code, ms });
      const tail = state.output.slice(-4000);
      resolve({
        ok: code === 0 && !timedOut && !stopped,
        code,
        ms,
        text: status,
        output: tail,
      });
    };

    let timer = null;
    try {
      // Its own process group, so stopping it stops what it started. Without
      // this, killing "sh" leaves "sleep" holding the pipe open and the window
      // waits out the whole command anyway.
      child = spawn(windows ? "powershell" : "sh", args, {
        cwd: state.cwd || home(),
        windowsHide: true,
        detached: !windows,
        env: process.env,
      });
    } catch (error) {
      finish(1, error);
      return;
    }

    // Nothing here talks to the command: a program that waits for input waits
    // for a closed pipe instead of hanging the window for two minutes.
    try {
      child.stdin.end();
    } catch {}

    child.stdout.on("data", (chunk) => {
      const text = core.stripAnsi(chunk.toString("utf8"));
      append(text);
      send("terminal:data", { text });
    });
    child.stderr.on("data", (chunk) => {
      const text = core.stripAnsi(chunk.toString("utf8"));
      append(text);
      send("terminal:data", { text });
    });
    child.on("error", (error) => finish(1, error));
    child.on("close", (code) => {
      clearTimeout(timer);
      finish(Number.isInteger(code) ? code : 1);
    });

    timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, TIMEOUT_MS);
    if (timer.unref) timer.unref();
  });
}

// Stopping means the command and everything it started. On Windows that is
// taskkill over the tree; everywhere else it is the process group the command
// was given when it was spawned.
function endTree(target, signal) {
  if (!target || !target.pid) return;
  if (process.platform === "win32") {
    try {
      spawn("taskkill", ["/pid", String(target.pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
    } catch {}
    return;
  }
  try {
    process.kill(-target.pid, signal);
  } catch {
    try {
      target.kill(signal);
    } catch {}
  }
}

function stop() {
  if (!child) return false;
  stopping = true;
  const dying = child;
  endTree(dying, "SIGTERM");
  setTimeout(() => {
    try {
      if (dying && dying.exitCode === null) endTree(dying, "SIGKILL");
    } catch {}
  }, 1500).unref?.();
  return true;
}

async function handle(command = {}) {
  const act = String(command.act || "open");
  try {
    if (act === "open") {
      if (!state.cwd) state.cwd = home();
      const wanted = command.path ? path.resolve(String(command.path)) : "";
      if (wanted) {
        const stat = await fs.stat(wanted).catch(() => null);
        if (!stat || !stat.isDirectory())
          return { ok: false, reason: "There is no folder at " + wanted + "." };
        state.cwd = wanted;
      }
      if (!state.output)
        append(
          "Shadow terminal. Type a command and press Enter. Anything that deletes or changes the system asks first.\n",
        );
      return { ok: true, text: "Terminal open in " + state.cwd + ".", listing: view() };
    }
    if (act === "run") {
      const line = String(command.command || command.text || "").trim();
      if (!line) return { ok: false, reason: "There is no command to run." };
      if (state.running) return { ok: false, reason: "A command is already running. Stop it first." };
      const classification = core.classify(line);
      // Two readings, and either one is enough: this panel's own rules, and
      // the rules the rest of the app already uses for shell commands.
      const risky = classification.risky || system.dangerous(line);
      if (risky) {
        const question =
          core.questionFor(classification, line) ||
          "This command changes something outside this window. Run it?";
        state.pending = { command: line, question, reasons: classification.reasons };
        state.status = "Waiting for you";
        return { ok: true, waiting: true, question, listing: view() };
      }
      state.history = core.historyAdd(state.history, line);
      const answer = await runNow(line);
      return { ...answer, listing: view() };
    }
    if (act === "approve") {
      // Only the window's own Run button reaches this. Shadow cannot.
      const pending = state.pending;
      if (!pending) return { ok: false, reason: "There is nothing waiting for a yes." };
      state.pending = null;
      state.history = core.historyAdd(state.history, pending.command);
      const answer = await runNow(pending.command);
      return { ...answer, listing: view() };
    }
    if (act === "cancel") {
      const had = Boolean(state.pending);
      state.pending = null;
      state.status = had ? "Cancelled" : state.status;
      return { ok: true, cancelled: had, listing: view() };
    }
    if (act === "stop") {
      const stopped = stop();
      state.status = stopped ? "Stopping" : state.status;
      return { ok: stopped, text: stopped ? "Stopped the command." : "Nothing was running.", listing: view() };
    }
    if (act === "clear") {
      state.output = "";
      state.status = "";
      return { ok: true, text: "Cleared.", listing: view() };
    }
    if (act === "cd") {
      const wanted = path.resolve(String(command.path || command.text || ""));
      if (!wanted) return { ok: false, reason: "Say which folder." };
      const stat = await fs.stat(wanted).catch(() => null);
      if (!stat || !stat.isDirectory())
        return { ok: false, reason: "There is no folder at " + wanted + "." };
      state.cwd = wanted;
      return { ok: true, text: "Now in " + wanted + ".", listing: view() };
    }
    if (act === "close") {
      close();
      return { ok: true, text: "Closed the terminal." };
    }
    return { ok: false, reason: "That is not something the terminal can do: " + act };
  } catch (error) {
    return { ok: false, reason: (error && error.message) || "That did not work." };
  }
}

function wire() {
  if (wired) return;
  wired = true;
  host().ipcMain.handle("terminal:do", async (event, command) => handle(command));
}

function open(startDir) {
  wire();
  if (win && !win.isDestroyed()) {
    win.show();
    win.focus();
    if (startDir) apply({ act: "cd", path: startDir }).catch(() => {});
    return win;
  }
  const { BrowserWindow, shell } = host();
  win = new BrowserWindow({
    width: 940,
    height: 620,
    minWidth: 600,
    minHeight: 360,
    title: brand.name + " Terminal",
    backgroundColor: "#16161c",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "terminal-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, "terminal.html"));
  win.on("closed", () => {
    win = null;
    stop();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  handle({ act: "open", path: startDir || "" }).catch(() => {});
  return win;
}

function close() {
  stop();
  if (win && !win.isDestroyed()) win.close();
  win = null;
}

function ready() {
  return Boolean(win && !win.isDestroyed());
}

async function call(script) {
  if (!ready()) throw Error("The terminal is not open.");
  return win.webContents.executeJavaScript(script, true);
}

async function apply(command) {
  return call("window.TERM.apply(" + JSON.stringify(command || {}) + ")");
}

async function controls() {
  return call("window.TERM.controls()");
}

async function stateOf() {
  return call("window.TERM.state()");
}

async function capture() {
  if (!ready()) throw Error("The terminal is not open.");
  const image = await win.webContents.capturePage();
  return image.toPNG();
}

module.exports = {
  open,
  close,
  ready,
  apply,
  controls,
  state: stateOf,
  capture,
  handle,
  reset,
  _state: state,
};
