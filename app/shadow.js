const { BrowserWindow, ipcMain, app } = require("electron");
const path = require("node:path"),
  fs = require("node:fs"),
  { spawn } = require("node:child_process");

const brand = require("./brand-data");
const { translateCommand, search } = require("./shadow-commands");
// shouldRearm is used by the re-arm timer below, which is a function of its own:
// requiring it inside enableWake() left it out of scope here, and every re-arm
// threw "shouldRearm is not defined".
const { shouldRearm, canRestart } = require("./wake");
function chrome() {
  for (const key of ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]) {
    const root = process.env[key];
    if (!root) continue;
    const exe = path.join(
      root,
      "Google",
      "Chrome",
      "Application",
      "chrome.exe",
    );
    if (fs.existsSync(exe)) return exe;
  }
  throw Error("Chrome installation not found.");
}
// PowerShell can't read scripts inside the app archive. They ship unpacked.
const script = (name) =>
  path
    .join(__dirname, name)
    .replace("app.asar" + path.sep, "app.asar.unpacked" + path.sep);
const windows = process.platform === "win32";
// The offline Freefall test needs the developer's Python environment. The
// folder is named after the app; one under an old name is still found.
const labPython = (() => {
  const names = [brand.slug, ...(brand.legacyNames || []).map((name) => String(name).toLowerCase())];
  const found = names
    .map((name) => path.resolve(__dirname, "../../." + name + "-env/Scripts/python.exe"))
    .find((at) => fs.existsSync(at));
  return found || path.resolve(__dirname, "../../." + brand.slug + "-env/Scripts/python.exe");
})();
// A setting this app keeps in its own folder. The file is named after the app;
// a copy under an old name is read until the setting is written again, so a
// rename does not lose a choice somebody already made.
function stateFile(name) {
  const dir = app.getPath("userData");
  const current = path.join(dir, brand.slug + "-" + name + ".txt");
  for (const old of brand.legacyNames || []) {
    const legacy = path.join(dir, String(old).toLowerCase() + "-" + name + ".txt");
    if (!fs.existsSync(current) && fs.existsSync(legacy)) return legacy;
  }
  return current;
}
function start(adapter) {
  const { nativeTheme } = require("electron");
  const themePath = stateFile("theme");
  const themes = ["system", "dark", "light"];
  try {
    const t = fs.readFileSync(themePath, "utf8");
    if (themes.includes(t)) nativeTheme.themeSource = t;
  } catch {}
  // A soft chime tells the person Jiwa heard them, like a smart speaker.
  const soundPath = stateFile("sound");
  let sound = true;
  try {
    sound = fs.readFileSync(soundPath, "utf8") !== "off";
  } catch {}
  // The wake choice survives a restart, like the theme and the chime setting.
  const wakePath = stateFile("wake");
  const saveWake = (mode) => {
    try {
      if (mode) fs.writeFileSync(wakePath, mode);
      else fs.rmSync(wakePath, { force: true });
    } catch {}
  };
  let listener,
    // When the recogniser last had to be restarted, so a microphone that keeps
    // failing is given up on instead of restarted for ever.
    wakeRestarts = [],
    wakeState = "off",
    // "live" or "local" while the person wants Hey Jiwa. An AI voice session
    // pauses the listener; it comes back when that session ends.
    wakeMode = null,
    idle,
    rearm,
    pending = false;
  const state = () => ({
    ...adapter.state(),
    theme: nativeTheme.themeSource,
    wake: wakeState,
    sound,
    // Hey Jiwa, dictation and spoken replies use Windows speech.
    windows,
    lab: windows && fs.existsSync(labPython),
  });
  let chimed = 0;
  // The feeling the last reply was spoken in. A stop or a cancel belongs to the
  // same moment, so it carries the same feeling instead of a flat beep.
  let lastEmotion = null;
  function chime(kind = "on", emotion = lastEmotion) {
    if (!sound || pulse.isDestroyed()) return;
    const now = Date.now();
    // Hey Jiwa followed by the voice session starting is one moment, one sound.
    if (kind === "on" && now - chimed < 1500) return;
    chimed = now;
    pulse.webContents.send(
      "shadow:chime",
      kind,
      feelings.has(emotion) ? emotion : null,
    );
  }
  function disableWake() {
    clearTimeout(idle);
    wakeState = "off";
    if (listener) {
      listener.kill();
      listener = null;
    }
  }
  // Reports what the local recogniser can actually see: which recognisers are
  // installed, whether the microphone opens, and whether speech is heard at all.
  function checkWake() {
    const { SystemRoot, APPDATA, LOCALAPPDATA, USERPROFILE, TEMP, PATH } =
      process.env;
    const child = spawn(
      path.join(SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        script("wake.ps1"),
        "-Diagnose",
      ],
      {
        env: { SystemRoot, APPDATA, LOCALAPPDATA, USERPROFILE, TEMP, PATH },
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    const lines = [];
    require("node:readline")
      .createInterface({ input: child.stdout })
      .on("line", (line) => {
        if (lines.length < 12) lines.push(line);
      });
    child.on("error", () => notify("error", "Speech check could not run."));
    child.on("exit", () => {
      if (!lines.length) {
        notify("error", "Speech check returned nothing.");
        return;
      }
      for (const line of lines) notify("note", line);
    });
  }
  function enableWake(cloud) {
    wakeMode = cloud ? "live" : "local";
    saveWake(wakeMode);
    const { Listener } = require("./wake");
    const session = new Listener();
    const { SystemRoot, APPDATA, LOCALAPPDATA, USERPROFILE, TEMP, PATH } =
      process.env;
    const child = (listener = spawn(
      path.join(SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-File", script("wake.ps1")],
      {
        env: { SystemRoot, APPDATA, LOCALAPPDATA, USERPROFILE, TEMP, PATH },
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      },
    ));
    wakeState = "starting";
    notify("wake", "Starting local speech recognition");
    const failed = () => {
      if (listener === child) {
        disableWake();
        notify(
          "error",
          "Check microphone permission and Windows English (US) speech.",
        );
      }
    };
    child.on("error", failed);
    child.on("exit", (code) => {
      if (listener !== child) return;
      // A recogniser that quits is usually the microphone being taken by
      // another app. Try twice before telling the person it is not working.
      const now = Date.now();
      wakeRestarts = wakeRestarts.filter((at) => now - at < 60000);
      if (code !== 0 && canRestart(wakeRestarts, now)) {
        wakeRestarts.push(now);
        notify("wake", "Restarting local speech recognition");
        disableWake();
        setTimeout(() => {
          if (!listener) enableWake(cloud);
        }, 1200);
        return;
      }
      failed();
    });
    require("node:readline")
      .createInterface({ input: child.stdout })
      .on("line", async (line) => {
        if (listener !== child) return;
        const standby = () => {
          wakeState = cloud ? "armed" : "standby";
          notify(
            "wake",
            cloud ? "Say Opensky to start AI voice" : "Say Opensky to wake",
          );
        };
        if (line === "READY") {
          standby();
          return;
        }
        // The helper reports every attempt with its confidence, and says MATCH
        // once the confidence clears its own threshold.
        if (line.startsWith("ERROR ")) {
          notify("error", line.slice(6));
          return;
        }
        if (line.startsWith("HEARD ")) {
          // Kept for the log only: a low-confidence guess is not a wake word.
          return;
        }
        if (!line.startsWith("MATCH ")) return;
        // The helper reports how sure it was: "shadow|0.81". A helper too old
        // to report one is treated as certain, so it keeps working.
        const [phrase, sure] = line.slice(6).split("|");
        const cmd = session.hear(
          phrase,
          Date.now(),
          cloud,
          sure === undefined || sure === "" ? 1 : sure,
        );
        if (!cmd) return;
        if (cmd === "stop") {
          chime("off");
          halt();
          return;
        }
        const startLive = cloud && cmd === "wake";
        clearTimeout(idle);
        if (cmd === "sleep") {
          chime("off");
          generation++;
          standby();
          return;
        }
        chime("on");
        wakeState = cloud ? "armed" : "awake";
        idle = setTimeout(standby, 30000);
        if (cmd === "help") {
          notify(
            "wake",
            "Try open Notepad, open Chrome, open calculator, scroll down or show numbers.",
          );
          return;
        }
        if (cmd === "wake" && !cloud) {
          notify("wake", "Listening for commands for 30 seconds");
          return;
        }
        if (pending || openingPage || adapter.state().active) {
          notify("wake", "Busy. Repeat when ready.");
          return;
        }
        const token = ++generation;
        pending = true;
        if (startLive) {
          disableWake();
          notify(
            "wake",
            "Starting AI voice. Wait for Listening before speaking.",
          );
        } else notify("wake", "Heard · " + cmd);
        try {
          if (cmd === "youtube search") {
            disableWake();
            show();
            await new Promise((r) => setTimeout(r, 300));
            if (token === generation && !w.isDestroyed())
              dictate("YouTube par ");
            return;
          }
          if (cmd === "open youtube") {
            await web(cmd);
            return;
          }
          if (w.isFocused()) w.minimize();
          await new Promise((r) => setTimeout(r, 400));
          if (
            token !== generation ||
            w.isDestroyed() ||
            adapter.state().active ||
            (!startLive && listener !== child) ||
            (startLive && !adapter.state().direct)
          )
            return;
          await adapter.dispatch(
            startLive ? "voice" : "send",
            startLive ? "" : cmd,
          );
        } catch {
          notify("error", "Command interrupted");
        } finally {
          pending = false;
        }
      });
  }
  // Brings listening back after a click, once nothing is running. It keeps
  // asking for two minutes; after that something is wrong and the card says so.
  const REARM_TRIES = 80;
  function scheduleRearm() {
    clearTimeout(rearm);
    let tries = 0;
    const again = () => {
      rearm = null;
      const state = adapter.state();
      const now = {
        wakeMode,
        listening: !!listener,
        active: !!state.active,
        voice: !!state.voice,
        closed: w.isDestroyed(),
      };
      // He turned it off, or the window is gone: nothing to bring back.
      if (!now.wakeMode || now.closed || now.listening) return;
      if (!shouldRearm(now)) {
        if (++tries > REARM_TRIES) return;
        rearm = setTimeout(again, 1500);
        return;
      }
      enableWake(wakeMode === "live");
    };
    rearm = setTimeout(again, 1500);
  }
  // Fit the dashboard on small or scaled screens, centered in the work area.
  const area = require("electron").screen.getPrimaryDisplay().workArea;
  const width = Math.min(1060, area.width - 48),
    height = Math.min(738, area.height - 48);
  const w = new BrowserWindow({
    width,
    height,
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    minWidth: Math.min(920, width),
    minHeight: Math.min(600, height),
    show: false,
    backgroundColor: "#090c16",
    autoHideMenuBar: true,
    title: require("./brand-data").name,
    icon: path.join(__dirname, "../assets", require("./brand-data").slug + ".png"),
    webPreferences: {
      preload: path.join(__dirname, "shadow-preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  w.removeMenu();
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  // This window is a page too. If its page dies, bring it back rather than
  // leaving a dead window on screen with nothing in it.
  w.webContents.on("render-process-gone", (event, details) => {
    notify("error", "The dashboard stopped (" + (details && details.reason) + ") and is reloading.");
    if (!w.isDestroyed())
      setTimeout(() => {
        try {
          w.reload();
        } catch {}
      }, 400);
  });
  let generation = 0,
    lab,
    openingPage = false,
    dictation,
    fade,
    speaker,
    speak = false;
  const feelings = new Set([
    "neutral",
    "warm",
    "happy",
    "excited",
    "calm",
    "serious",
    "sad",
    "playful",
  ]);
  function speakReply(text, emotion) {
    if (feelings.has(emotion)) lastEmotion = emotion;
    if (!speak || listener || dictation || adapter.state().voice || !text)
      return;
    if (speaker) speaker.kill();
    const { SystemRoot, APPDATA, LOCALAPPDATA, USERPROFILE, TEMP, PATH } =
      process.env;
    const p = (speaker = spawn(
      path.join(SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        script("speak.ps1"),
        ...(feelings.has(emotion) ? ["-Emotion", emotion] : []),
      ],
      {
        env: { SystemRoot, APPDATA, LOCALAPPDATA, USERPROFILE, TEMP, PATH },
        windowsHide: true,
        stdio: ["pipe", "ignore", "ignore"],
      },
    ));
    p.on("error", () => notify("error", "Speech unavailable"));
    p.on("exit", (code) => {
      if (speaker === p) {
        speaker = null;
        if (code) notify("error", "Windows speech could not play");
      }
    });
    p.stdin.on("error", () => {});
    p.stdin.end(String(text).slice(0, 450));
  }
  const pulse = new BrowserWindow({
    width: 340,
    height: 84,
    show: false,
    frame: false,
    transparent: true,
    focusable: false,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "pulse-preload.js"),
      // The chime plays without a click, even while the card is hidden.
      autoplayPolicy: "no-user-gesture-required",
      backgroundThrottling: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  pulse.setIgnoreMouseEvents(true);
  pulse.setContentProtection(true);
  pulse.loadFile(path.join(__dirname, "pulse.html"));
  w.on("restore", () => pulse.isDestroyed() || pulse.hide());
  const notify = (kind, text = "", emotion = lastEmotion) => {
    if (kind === "voice" || kind === "stop") disableWake();
    if (kind === "voice") chime("on", emotion);
    if (kind === "ended") {
      chime("off", emotion);
      // Hands-free: listen for Hey Jiwa again once the AI voice session ends.
      if (wakeMode && !listener && !w.isDestroyed())
        setTimeout(() => {
          if (
            wakeMode &&
            !listener &&
            !w.isDestroyed() &&
            !adapter.state().voice
          )
            enableWake(wakeMode === "live");
        }, 900);
    }
    if (!w.isDestroyed())
      w.webContents.send("shadow:event", { kind, text, ...state() });
    if (pulse.isDestroyed() || w.isDestroyed()) return;
    if (kind === "stop") {
      pulse.hide();
      return;
    }
    if (
      !w.isFocused() &&
      [
        "voice",
        "heard",
        "missed",
        "wake",
        "step",
        "busy",
        "done",
        "review",
        "notice",
        "reply",
        "paused",
      ].includes(kind)
    ) {
      const a = require("electron").screen.getPrimaryDisplay().workArea;
      const [width, height] = pulse.getSize();
      pulse.setPosition(a.x + a.width - width - 8, a.y + a.height - height - 8);
      pulse.webContents.send("shadow:pulse", { kind, text });
      pulse.showInactive();
      clearTimeout(fade);
      // A question or a pause stays until the next event; news fades.
      const keep = ["review", "paused", "notice"].includes(kind);
      fade = setTimeout(
        () => {
          if (pulse.isDestroyed()) return;
          pulse.webContents.send("shadow:pulse", null);
          fade = setTimeout(() => pulse.isDestroyed() || pulse.hide(), 260);
        },
        keep ? 9000 : kind === "voice" || kind === "wake" ? 4200 : 3200,
      );
    }
  };
  function halt() {
    wakeMode = null;
    expires = 0;
    clearTimeout(rearm);
    rearm = null;
    disableWake();
    generation++;
    if (speaker) {
      speaker.kill();
      speaker = null;
    }
    if (dictation) {
      dictation.kill();
      dictation = null;
    }
    if (lab) {
      lab.kill();
      lab = null;
    }
    adapter.stop();
    notify("stop", "Session stopped");
  }
  function dictate(prefix = "") {
    const { SystemRoot, APPDATA, LOCALAPPDATA, USERPROFILE, TEMP, PATH } =
      process.env;
    const p = (dictation = spawn(
      path.join(SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-File", script("dictate.ps1")],
      {
        env: { SystemRoot, APPDATA, LOCALAPPDATA, USERPROFILE, TEMP, PATH },
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      },
    ));
    adapter.dictating?.();
    notify("dictating", "Starting Windows speech • English US");
    const resumeToken = generation;
    async function end(text) {
      if (dictation !== p) return;
      dictation = null;
      p.kill();
      if (prefix) {
        if (text?.trim()) await web(prefix + text.trim().slice(0, 300));
        else notify("error", "I missed the search. Say YouTube search again.");
        // Only when listening was on: a YouTube search must not turn the wake
        // word back on for someone who had switched it off.
        if (
          wakeMode &&
          !w.isDestroyed() &&
          !listener &&
          !adapter.state().active &&
          resumeToken === generation
        )
          enableWake(wakeMode === "live");
        return;
      }
      if (text)
        w.webContents.send(
          "shadow:transcript",
          prefix + text.slice(0, prefix ? 300 : 1500),
        );
      notify(
        text ? "dictated" : "error",
        text
          ? "Voice draft ready • review and send"
          : "No speech detected. Check your Windows microphone.",
      );
    }
    require("node:readline")
      .createInterface({ input: p.stdout })
      .on("line", (s) => {
        if (dictation !== p) return;
        if (s === "READY" && prefix)
          notify("dictating", "What should I search for on YouTube?");
        else if (s === "READY")
          notify("dictating", "Listening locally • one English command");
        if (s.startsWith("TEXT ")) end(s.slice(5));
      });
    p.on("exit", () => end());
    p.on("error", () => end());
    setTimeout(() => end(), 20000).unref();
  }
  function show() {
    if (!w.isDestroyed()) {
      w.restore();
      w.show();
      w.focus();
    }
  }
  function demo() {
    const env = {
      SystemRoot: process.env.SystemRoot,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      APPDATA: process.env.APPDATA,
      USERPROFILE: process.env.USERPROFILE,
      PATH: process.env.PATH,
      TEMP: process.env.TEMP,
    };
    const child = (lab = spawn(
      labPython,
      ["-B", path.join(__dirname, "lab.py")],
      { env, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
    ));
    notify("lab", "Freefall • starting offline test");
    require("node:readline")
      .createInterface({ input: child.stdout })
      .on("line", (s) => {
        if (lab === child && s.length < 120) notify("lab", s);
      });
    child.on("error", () => {
      if (lab === child) {
        lab = null;
        notify("error", "Freefall environment unavailable");
      }
    });
    child.on("exit", (code) => {
      if (lab === child) {
        lab = null;
        notify(
          code ? "error" : "done",
          code ? "Freefall test failed" : "Offline test completed",
        );
      }
    });
  }
  let lastSite,
    expires = 0;
  async function web(text) {
    const dest = search(text, Date.now() < expires ? lastSite : undefined);
    if (!dest) return false;
    if (openingPage || adapter.state().active) {
      notify("error", "Finish the current task first.");
      return true;
    }
    if (dest === "query") {
      show();
      w.webContents.send(
        "shadow:transcript",
        /google/i.test(text) ? "Google par " : "YouTube par ",
      );
      notify(
        "error",
        "Enter your search after the site name, then press Send.",
      );
      return true;
    }
    const id = generation;
    openingPage = true;
    adapter.webCommand?.();
    try {
      await new Promise((resolve, reject) => {
        const child = spawn(chrome(), ["--new-tab", dest], {
          stdio: "ignore",
          detached: true,
        });
        child.once("error", reject);
        child.once("spawn", () => {
          child.unref();
          resolve();
        });
      });
      if (id === generation) {
        lastSite = dest.startsWith("https://www.youtube.com/")
          ? "youtube"
          : "google";
        expires = Date.now() + 120000;
        notify("done", "Opened " + lastSite + " in Chrome");
      }
    } catch {
      notify("error", "Chrome could not open. Check your Chrome installation.");
    } finally {
      openingPage = false;
    }
    return true;
  }
  ipcMain.handle("shadow:action", async (e, op, data) => {
    if (
      w.isDestroyed() ||
      e.sender !== w.webContents ||
      e.senderFrame !== w.webContents.mainFrame
    )
      return;
    if (op === "state") return state();
    if (["chooseFile", "showFile", "forgetFile", "routine"].includes(op)) {
      if (!w.isFocused() || adapter.state().active || occupied())
        return "Stop the current task first.";
      await adapter.taskSetting(op, data, w);
      return state();
    }
    if (op === "scan" || op === "install" || op === "daily") {
      if (op === "daily" && typeof data === "boolean") adapter.daily(data);
      if (op === "scan") await adapter.scan();
      if (op === "install" && typeof data === "string")
        await adapter.install(data);
      return state();
    }
    if (op === "theme" && themes.includes(data)) {
      nativeTheme.themeSource = data;
      fs.writeFileSync(themePath, data);
      return state();
    }
    if (op === "sound") {
      sound = data === true;
      fs.writeFileSync(soundPath, sound ? "on" : "off");
      if (sound) {
        chimed = 0;
        chime("on");
      }
      return state();
    }
    if (op === "liveReplies" && typeof data === "boolean" && w.isFocused()) {
      adapter.liveReplies(data);
      return state();
    }
    if (op === "wake-check") {
      checkWake();
      return;
    }
    if (op === "speak") {
      speak = data === true;
      if (!speak && speaker) {
        speaker.kill();
        speaker = null;
      }
      notify(
        "note",
        speak ? "Spoken replies enabled for text tasks" : "Replies muted",
      );
      return;
    }
    if (
      op === "stop" ||
      (op === "send" &&
        typeof data === "string" &&
        /^(stop|ruko|रुको)$/i.test(data.trim()))
    )
      return halt();
    if (op === "quit") return app.quit();
    if (openingPage || lab || dictation || pending || adapter.state().active)
      return "Stop the current task first.";
    if (op === "wake") {
      if (listener) {
        halt();
        return;
      }
      const cloud = data === "live";
      if (cloud && !adapter.state().direct)
        return "Connect a direct voice provider first.";
      if (speaker) {
        speaker.kill();
        speaker = null;
      }
      enableWake(cloud);
      return;
    }
    if (op !== "bar" && (listener || wakeMode)) {
      if (listener) {
        disableWake();
        notify("sync", "Wake listening paused");
      }
      // A click stops the listener while the app handles it, and it has to come
      // back on its own. One retry was not enough: a click that started
      // something slow was still busy when it came due, and listening stayed
      // off until the next click.
      scheduleRearm();
    }
    if (op === "voice-settings") {
      await adapter.panel("voice");
      return;
    }
    if (op === "dictate" || op === "voice") {
      if (speaker) {
        speaker.kill();
        speaker = null;
      }
      if (op === "dictate" || !adapter.state().direct) {
        dictate();
        return;
      }
    }
    if (op === "demo") {
      demo();
      return;
    }
    if (
      !["bar", "voice", "ai", "main", "ask", "send", "key", "server"].includes(
        op,
      )
    )
      return;
    const id = ++generation;
    const text = op === "send" && typeof data === "string" ? data.trim() : "";
    if (op === "send" && (!text || text.length > 1500))
      return "Use a command up to 1,500 characters.";
    if (op === "send" && (await web(text))) return;
    if (["main", "ai", "ask", "key", "server"].includes(op)) {
      await adapter.panel(op);
      return;
    }
    notify(
      "route",
      op === "bar"
        ? "Floating controls opened"
        : op === "voice"
          ? "Voice requested"
          : "Command submitted",
    );
    w.minimize();
    await new Promise((r) => setTimeout(r, 360));
    if (id === generation && !w.isDestroyed()) await adapter.dispatch(op, text);
  });
  w.once("closed", () => {
    disableWake();
    if (speaker) speaker.kill();
    if (dictation) dictation.kill();
    if (lab) lab.kill();
    clearTimeout(fade);
    app.quit();
  });
  w.once("ready-to-show", () => {
    if (!adapter.hidden) show();
    notify("ready", "Windows controller ready");
  });
  w.loadFile(path.join(__dirname, "shadow.html"));
  const occupied = () =>
    !!(openingPage || lab || dictation || pending || speaker);
  // Say it in one line when an update landed, so he sees that it happened.
  try {
    const versionPath = stateFile("version");
    const seen = fs.readFileSync(versionPath, "utf8").trim();
    const now = app.getVersion();
    if (seen && seen !== now)
      setTimeout(() => notify("note", "Updated to " + now), 3000);
    if (seen !== now) fs.writeFileSync(versionPath, now);
  } catch {}
  // A restart for an update leaves a note naming the version it was going to.
  // Coming back on the old version means the update did not land, and saying
  // nothing then looks exactly like nothing having happened.
  try {
    const pendingPath = path.join(app.getPath("userData"), "update-pending.txt");
    const target = fs.readFileSync(pendingPath, "utf8").trim();
    fs.rmSync(pendingPath, { force: true });
    const now = app.getVersion();
    if (target && target !== now)
      setTimeout(
        () =>
          notify(
            "error",
            "The update to " + target + " didn't finish. Still on " + now + ".",
          ),
        3000,
      );
  } catch {}
  // Come back on the wake word if it was on last time, once the window exists.
  try {
    const saved = fs.readFileSync(wakePath, "utf8").trim();
    if (windows && (saved === "live" || saved === "local"))
      setTimeout(() => {
        if (!listener && !adapter.state().active && !adapter.state().voice)
          enableWake(saved === "live");
      }, 2500);
  } catch {}
  return {
    notify,
    show,
    speakReply,
    web,
    window: w,
    occupied,
    acknowledge: (emotion) => chime("complete", emotion ?? lastEmotion),
  };
}
module.exports = { start, translateCommand, search, chrome };
