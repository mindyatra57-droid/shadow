const {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  Notification,
  ipcMain,
  screen,
  desktopCapturer,
  session,
  systemPreferences,
  safeStorage,
  clipboard,
  ClipboardItem,
  nativeImage,
  shell,
} = require("electron");
// The request must survive failed session detection. Exit before registering
// provider handlers or loading saved auto-listen preferences on any fallback.
// Identity comes from brand.json through brand-data.js. The name and the
// per-app data folder keep this install separate from any other build.
const brand = require("./brand-data");
const repoUrl = brand.repo
  ? "https://github.com/" + brand.repo
  : brand.website;
// Test harnesses stand in for Electron with a partial app object.
if (typeof app.setName === "function") app.setName(brand.name);
if (typeof app.setPath === "function" && typeof app.getPath === "function")
  app.setPath(
    "userData",
    require("node:path").join(app.getPath("appData"), brand.slug),
  );
const waylandOnly = process.env.OPENSKY_WAYLAND_LOCAL === "1";
const linux = process.platform === "linux";
const driver = linux ? require("./linux").linux() : require("./native");
const { wayland } = driver;
if (waylandOnly && !wayland) {
  console.error(
    "OPENSKY_WAYLAND_LOCAL requires a niri or Sway Wayland session.",
  );
  return app.exit(1);
}

const fs = require("node:fs");
const path = require("node:path");
const { execFile, spawn } = require("node:child_process");
const { promisify } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const {
  languageCatalog,
  languageCode,
  languageInstructions,
  whisperLanguage,
} = require("./languages");
const { LocalCommands, folders, programs, validate } = require("./commands");
const { windowsApps, openWindowsApp } = require("./windows-apps");
const Live = require("./realtime");
const { Gemini } = require("./gemini");
const LocalVision = require("./local-vision");
const MiniCPM = require("./minicpm");
const { Vercel, CustomGateway, gatewayModels } = require("./vercel");
const { DeepSeek, deepseekModels } = require("./deepseek");
const {
  ready,
  discover,
  transcribe,
  endpoint,
  usePackagedWhisper,
  WhisperUnavailable,
} = require("./local-services");
const { WhisperServer } = require("./whisper");
const { Subscription, Server } = require("./codex");
const { OpenRouter, OpenRouterText, catalog } = require("./openrouter");
const { OpenAI, Google } = require("./openai");
const { TrustedRouter, trustedRouterModels } = require("./trustedrouter");
const {
  takeProviderEnvironment,
  availableKey,
  modelSettings,
  credentials,
  readKey,
  saveConfig,
  codexModels,
  liveModels,
  slots,
} = require("./providers");
const { setOption } = require("./options");
const { checkKey, inspectServer } = require("./connections");
const { trouble, unanswered, unsure } = require("./trouble");
const { serviceName, isLive } = require("./ai");
const { Hotkey, labels } = require("./hotkey");
const { useConnectorFolder, installConnector } = require("./connector");
const codex = require("./codex");
const whatsapp = require("./whatsapp");
const { Notes } = require("./notes");
const knowledge = require("./knowledge");
const studio = require("./studio");
const attachments = require("./attachments");
const { Links, plan: planLink, rewrite: rewriteLinks } = require("./links");
const selfUpdate = require("./self-update");
const lightMode = require("./light");
const owner = require("./owner");
const intents = require("./local-intents");
const ownerLog = require("./owner-log");
const ownerPanel = require("./owner-panel");
const ownerTools = require("./owner-tools");
const os = require("node:os");
const crypto = require("node:crypto");
const music = require("./music-window");
const { Watch } = require("./network");
const appMap = require("./app-map");
const apps = require("./apps");
const studyApps = require("./study-apps");
const { Index } = require("./vector");
const { Tokens } = require("./tokens");
const rollback = require("./rollback");
const { Abilities, describeStep } = require("./abilities");
const {
  Plan,
  screenNote,
  saveResume,
  loadResume,
  clearResume,
} = require("./plan");
const inspect = require("./inspect");
const { Memory } = require("./memory");
// One WhatsApp session for the whole app. The profile, the QR and the send log
// live in Shadow's own data folder, next to preferences.json.
// Class notes: one writer for the app, and only while he has asked for it.
// Off in a fresh install; the first ask says what it does before it starts.
let notesSession = null;
// An older installer that has been fetched and is waiting for a clear yes.
let rollbackReady = null;
// Abilities Shadow wrote for itself, kept in its own data folder.
let abilitiesStore = null;
let abilitiesOn = false;
// The plan for the task in front, so the bar can say which step is running and
// a failure can name the step it happened on.
let taskPlan = null;
// Where a stopped plan waits, so it can be picked up instead of started again.
function planFile() {
  return path.join(app.getPath("userData"), "plan.json");
}
// A plan that stopped partway is written down before it is forgotten. A plan
// that ran to the end has nothing to pick up, so the file goes.
function keepPlan() {
  try {
    if (taskPlan?.usable && !taskPlan.finished)
      saveResume(planFile(), { plan: taskPlan, asked: request });
  } catch {
    console.warn("Could not keep the plan.");
  }
}
// Everything Shadow remembers, in its own folders under the data folder.
let memoryStore = null;
let memoryOn = false;
// The line his latest words were written to, so the answer lands on it.
let chatAt = 0;
// The local page served for a site that was just built, if one is running.
let localServer = null;
// What each app looked like when it was read, for this session.
const appMaps = new inspect.Maps();
// The key the machine already keeps, used to seal every memory line. Null on a
// machine with no keyring: the files stay readable rather than the app refusing
// to remember anything.
function memoryCipher() {
  try {
    if (!safeStorage?.isEncryptionAvailable?.()) return null;
    return {
      seal: (text) => safeStorage.encryptString(text).toString("base64"),
      open: (data) => safeStorage.decryptString(Buffer.from(data, "base64")),
    };
  } catch {
    return null;
  }
}
function memory() {
  // Nothing is written before the app has its data folder.
  if (!memoryOn) return null;
  if (!memoryStore && typeof app.getPath === "function") {
    memoryStore = new Memory({
      root: path.join(app.getPath("userData"), "memory"),
      cipher: memoryCipher(),
    });
    // What was written before the seal existed is sealed now, in place, and
    // still reads either way. A failure here is not worth losing a task over.
    try {
      const sealed = memoryStore.migrate();
      if (sealed.lines)
        console.log("Memory: sealed " + sealed.lines + " older entries.");
    } catch {
      console.warn("Could not seal older memory. It still reads.");
    }
  }
  return memoryStore;
}
// The index over notes, cards, pages he read and what Shadow remembers. Built
// once, saved beside memory, and refreshed when something is added.
let indexStore = null;
function index() {
  if (!memoryOn || typeof app.getPath !== "function") return null;
  if (!indexStore) {
    indexStore = new Index({ file: path.join(app.getPath("userData"), "index.json") });
    indexStore.load();
  }
  return indexStore;
}
// Sign-in tokens for services he connects, sealed with the same key as memory.
let tokenStore = null;
function tokens() {
  if (!memoryOn || typeof app.getPath !== "function") return null;
  if (!tokenStore)
    tokenStore = new Tokens({
      file: path.join(app.getPath("userData"), "tokens.json"),
      cipher: memoryCipher(),
    });
  return tokenStore;
}
// Everything already remembered goes into the index once, so a question can be
// answered by meaning on the first day and not only after something new is
// written. Runs in the background of the first task; nothing waits on it.
function rebuildIndex() {
  const store = memory();
  const idx = index();
  if (!store || !idx) return 0;
  const entries = [];
  for (const kind of ["task", "chat", "note", "card", "source", "topic"]) {
    let list = [];
    try {
      list = store.list(kind, { limit: 500 });
    } catch {
      continue;
    }
    for (const entry of list) {
      const text =
        entry.text ||
        [entry.title, entry.asked, entry.result, entry.said, entry.replied, entry.front, entry.back]
          .filter(Boolean)
          .join(" ");
      if (!text) continue;
      entries.push({
        collection: kind,
        id: String(entry.at),
        text: String(text).slice(0, 4000),
        title: entry.title || entry.asked || "",
        at: entry.at,
      });
    }
  }
  idx.rebuild(entries);
  idx.save();
  return idx.size;
}
// The internet can go and come back. When it goes and the model on this PC is
// ready, Shadow answers on that instead of dead-ending, and moves back when the
// connection returns. He is told once each way, in one sentence.
let netWatch = null;
let offlineProvider = null;
function localModelReady() {
  try {
    return onDevice?.state?.().state === "ready";
  } catch {
    return false;
  }
}
function watchConnection() {
  if (netWatch) return;
  netWatch = new Watch({
    onOffline: () => {
      if (provider() === "here" || !localModelReady()) return;
      offlineProvider = provider();
      // Recorded, so a restart while the net is down does not leave him on the
      // local model for good.
      config = { ...config, provider: "here", providerBeforeOffline: offlineProvider };
      write(config);
      hub?.notify("note", "The internet dropped, so I am answering on the model on this PC.");
      refreshSettings();
    },
    onOnline: () => {
      const back = offlineProvider || config.providerBeforeOffline || null;
      if (!back) return;
      config = { ...config, provider: back };
      delete config.providerBeforeOffline;
      offlineProvider = null;
      write(config);
      hub?.notify("note", "The internet is back, so I am on " + serviceName(provider()) + " again.");
      refreshSettings();
    },
  });
  netWatch.start();
}
const noAbilities = {
  match: () => null,
  names: () => [],
  add: () => {
    throw Error("There is no data folder to keep an ability in.");
  },
  remove: () => false,
};
function learned() {
  // Off until the app has its data folder: the abilities live there, and
  // nothing is read before there is somewhere to read from.
  if (!abilitiesOn) return noAbilities;
  if (!abilitiesStore) {
    if (typeof app.getPath !== "function") return noAbilities;
    abilitiesStore = new Abilities({
      file: path.join(app.getPath("userData"), "abilities.json"),
      validate,
    });
  }
  return abilitiesStore;
}
let whatsappService = null;
function wa() {
  if (!whatsappService)
    whatsappService = whatsapp.getService({
      dataDir: path.join(app.getPath("userData"), "whatsapp"),
      logger: (message) => console.log("WhatsApp:", message),
    });
  return whatsappService;
}
// After the first scan the session reconnects on its own at launch. Before
// that nothing starts a browser: the model asks, and the window opens then.
function startWhatsApp() {
  if (waylandOnly) return;
  const service = wa();
  const notice = (title, body) => {
    if (config.whatsappNotices === false || !Notification.isSupported()) return;
    const popup = new Notification({ title, body: String(body).slice(0, 180) });
    popup.on("click", () => hub?.show());
    popup.show();
  };
  service.on("failure", ({ line }) => {
    console.log("WhatsApp:", line);
    notice(brand.name + " · WhatsApp", line);
  });
  // Ten seconds after the scan, say whether it can actually read: the line
  // counts the chats it sees, or says what to do instead.
  service.on("checked", (check) => {
    console.log("WhatsApp:", check.line);
    notice(brand.name + " \u00b7 WhatsApp", check.line);
  });
  service.on("message", (m) => {
    if (!m || !m.body) return;
    const who = m.isGroup ? m.chat + " (group)" : m.from || m.chat;
    notice(who, m.body);
  });
  if (service.hasSession()) service.start();
}
const { OnDevice } = require("./on-device");
const { Setup } = require("./setup-window");
const { Presence } = require("./presence");
const { normalizeBaseUrl } = require("./gateway-url");
const { Updates } = require("./updates");
const { permissions, requestMicrophone, OldAccess } = require("./permissions");
const { compact, BarBounds } = require("./bar-bounds");
const { Visibility, watchActiveWindow } = require("./visibility");
const {
  Guard,
  Changed,
  needsReview,
  missedClick,
} = require("./controls/guard");
const {
  humanPath,
  settleBeforeClick,
  wheelPath,
  strokePoints,
} = require("./motion");
const { Answer } = require("./controls/answer");
const { frontApp } = require("./controls/front");
const { operations, planWindow } = require("./window-control");
const { TaskFiles, windowsChooser, gmailURL } = require("./task-files");
const taskFiles = new TaskFiles((name) => app.getPath(name));
const { Numbers, numberCommand } = require("./controls/numbers");
const { platformAccess } = require("./controls/platform");
const { pointTarget } = require("./controls/map");
const { closeLabelWorker } = require("./pointing");
const { romanize } = require("./hinglish");
const { isWorkflow, managesWorkflows, workflow } = require("./workflows");
const {
  approve,
  patchMatches,
  reviewing,
  reviewCount,
} = require("./controls/review");
const { paste } = require("./paste");
const { portalDisplay, portalSource } = require("./gnome");
const { Login, LOGIN_FLAG, startAtLoginOnInstall } = require("./login");
const {
  pointerMode,
  movedDuringAction,
  watchMovement,
  alignWindowsPointer,
  typeWindowsText,
} = require("./input-guard");
const { language, translate } = require("./i18n");
let locale = "en";
require("./i18n").setBrandName(brand.name);
require("./i18n").setLegacyNames(brand.legacyNames);
const tr = (text, values) => translate(locale, text, values);
const jiwa = require("./jiwa");
let hub;
let visibility;
const provider = () =>
  config.provider || availableKey(config, providerEnv) || "chatgpt";
let auth;
let chatAudioModels;
function rememberModels(models) {
  chatAudioModels = models.filter((m) => m.audio).map((m) => m.id);
  return models;
}
async function account(login) {
  auth?.close("Sign-in cancelled.");
  const client = (auth = new Server());
  try {
    const list = async () =>
      rememberModels(codexModels((await client.request("model/list")).data));
    if (await client.account()) return await list();
    if (!login) return [];
    const { authUrl, loginId } = await client.request("account/login/start", {
      type: "chatgpt",
    });
    const url = new URL(authUrl);
    if (url.origin !== "https://auth.openai.com")
      throw Error("Unexpected sign-in location.");
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Sign-in timed out. Try again.")),
        180000,
      );
      client.onError = (message) => {
        clearTimeout(timer);
        reject(Error(message));
      };
      client.onEvent = ({ method, params }) => {
        if (method !== "account/login/completed" || params.loginId !== loginId)
          return;
        clearTimeout(timer);
        if (params.success) resolve(true);
        else reject(Error("Sign-in was cancelled."));
      };
      shell.openExternal(authUrl).catch((e) => {
        clearTimeout(timer);
        reject(e);
      });
    });
    return await list();
  } finally {
    client.close();
    if (auth === client) auth = null;
  }
}
const localOnlyMessage = "Try scroll, screenshot, open or label.";
const movedTargetNote = "The target moved. No further input was sent.";
function setupHandler(name, fn) {
  if (!waylandOnly) ipcMain.handle(name, fn);
}
const shortcuts = new LocalCommands();
shortcuts.learned = learned;
// Keep overlay bounds and input transparency under XWayland. Hyprland handles
// actual input and capture, including native Wayland clients.
// GNOME does the same through its desktop portal.
const compositor = Boolean(driver.hypr || driver.gnome);
if (compositor) app.commandLine.appendSwitch("ozone-platform", "x11");
// Electron selects Wayland or X11 before running this file. Let the GNOME
// relaunch pass the original environment to Opensky itself, once.
const relaunch =
  driver.gnome &&
  !process.argv.includes("--stop") &&
  !process.argv.some((arg) => arg.startsWith("--ozone-platform="));
const providerEnv = relaunch ? {} : takeProviderEnvironment(process.env);
const mac = process.platform === "darwin";
let bar,
  overlay,
  presence,
  setup,
  hotkey,
  onDevice,
  live,
  voice = false,
  awaitingMic = false,
  busy = false,
  epoch = 0,
  previous,
  escapeTime = 0,
  escapeTimer,
  idleTimer,
  clearMarks,
  stopActiveWatch;
// A custom port means someone runs their own speech server.
let whisper = null;
const packagedPrograms = (name) =>
  app.isPackaged
    ? path.join(process.resourcesPath, name)
    : path.join(
        __dirname,
        "../vendor",
        name,
        (mac ? "mac" : "win") + "-" + process.arch,
      );
function packagedWhisper() {
  if (linux || process.env.OPENSKY_WHISPER_PORT) return;
  const server = new WhisperServer(packagedPrograms("whisper"));
  server.incomplete = !server.available();
  // From source, people may not have built it. An installed app always has it.
  if (server.incomplete && !app.isPackaged) return;
  whisper = server;
  usePackagedWhisper(server);
}
let config = {},
  configPath,
  shortcut,
  barReady = false,
  startedAtLogin = false,
  startAtLoginOn = false;
const ui = (name, data) => {
  if (hub) {
    if (name === "busy" && !data) hub.notify("sync");
    if (name === "busy" && data) hub.notify("busy", "Processing request");
    if (name === "review" && data)
      hub.notify("review", "Waiting for your approval");
    if (name === "reset") hub.notify("stop", "Desktop controls stopped");
    if (name === "prefs") hub.notify("prefs");
    if (name === "end")
      hub.notify(
        data.kind,
        {
          done: "Task complete",
          reply: "Response received",
          notice: "Check the floating bar",
          missed: "Try again",
          paused: "Paused for review",
        }[data.kind] || "Response available",
      );
  }
  return bar && !bar.isDestroyed() && bar.webContents.send("ui", name, data);
};
// What the menu says while something happens.
let doingNow = "";
const status = (text) => {
  doingNow = text;
  ui("status", text);
};
// Show how a request ended: “done”, “reply”, “paused”, “missed” or “notice”.
function end(kind, data) {
  // A task that stopped short of its last step keeps the rest, so it can be
  // picked up where it stopped instead of started again.
  if (kind !== "done" && kind !== "reply") keepPlan();
  ui("end", {
    kind,
    ...(kind === "notice" ? { notice: data } : { text: data }),
  });
  // The practice in setup moves on when a request has worked.
  setup?.ended(kind);
}
// A step that was refused is not an answer. Whatever the model does with a
// tool's error text, the person hears a sentence in their own language.
const RAW_REFUSAL =
  /^(?:Invalid text|Invalid text for this app|Invalid text for the editor|Unsupported app|Unsupported action[^\n]*|Unsupported shortcut|Unsupported window target|Expected 1[–-]\d+ actions)$/i;
function spoken(message) {
  const said = String(message ?? "").trim();
  if (!said || !RAW_REFUSAL.test(said)) return message;
  return languageCode(config.language) === "en"
    ? "That did not come through as something I can do. Say it again, a little more plainly?"
    : "Yeh request mere samajh mein nahi aayi. Thoda saaf batao kya karna hai?";
}
// Messages reach us translated. Keep the original to tell what went wrong.
const originals = new Map();
const trace = (text, values) => {
  const out = tr(text, values);
  if (originals.size > 200) originals.clear();
  originals.set(out, text);
  return out;
};
// The request as it was typed or heard, so nobody has to repeat it.
let request = "",
  acted = false;
// When the owner gate or the language was last answered without a model, so a
// transcript that arrives in fragments is not answered once per fragment.
let directAt = 0;
function problem(message) {
  message = spoken(message);
  const original = originals.get(message) || message;
  if (original === "Action cancelled") {
    if (!answered || answered.why === "stop") return;
    return end("notice", unanswered(answered.why, answered.effect, tr));
  }
  if (original === "Paused · You took control")
    return end("paused", tr("Paused. You took over."));
  // There is nothing to carry on, set up or switch to in local-only mode.
  if (waylandOnly)
    return end("notice", {
      title: tr(
        original.startsWith("Paused · ") ? "Paused" : "That didn’t work",
      ),
      text: original.startsWith("Paused · ")
        ? tr(message).replace(/^[^·]+· /, "")
        : tr(message),
      right: { label: tr("OK"), act: "dismiss" },
    });
  if (original.startsWith("Paused · ") || original === "Cancelled")
    return end("notice", {
      title: tr("Paused"),
      text: tr(message).replace(/^[^·]+· /, ""),
      left: { label: tr("Stop"), act: "dismiss" },
      right: { label: tr("Carry on"), act: "carry" },
    });
  end(
    "notice",
    trouble(message, {
      original,
      connection: provider(),
      platform: process.platform,
      tr,
    }),
  );
}
const primary = () => screen.getPrimaryDisplay();
// On GNOME the person picks which display to share.
const shared = () => {
  if (!driver.gnome) return primary();
  const display = portalDisplay(screen.getAllDisplays(), driver.portal.bounds);
  if (!display) throw Error("Can't verify the display selected in GNOME.");
  return display;
};
const { Queue, notice } = require("./queue");
// Background work: a queue Shadow works through when nothing else is running.
let queue;
const tasks = () =>
  (queue ??= new Queue({
    file: require("node:path").join(app.getPath("userData"), "queue.json"),
  }));
const apiKey = () => readKey(provider(), config, safeStorage, providerEnv);
const guard = new Guard({
  access: platformAccess(),
  bounds: () => {
    if (
      compositor ||
      (mac && !systemPreferences.isTrustedAccessibilityClient(false))
    )
      return null;
    const display = primary();
    if (mac) return display.bounds;
    if (linux && display.scaleFactor !== 1) return null;
    return linux
      ? display.bounds
      : screen.dipToScreenRect(null, display.bounds);
  },
  showLabel: mark,
  read: () => media("frame"),
  front: frontApp,
  approve: async (proposal) => {
    let keyboard = false;
    const spoken = await canHearAnswer(proposal.signal);
    const allowed = await approve(proposal, tr, {
      locale,
      display: shared(),
      anchor: driver.gnome ? undefined : layout.anchor(),
      globalKeys: !driver.gnome,
      listen: spoken ? listenForAnswer : undefined,
      onEnd: (why, question) => {
        answered = { why, question, effect: proposal.kind };
      },
      onStop: () => stop(),
      onVisible: (visible) => {
        ui("review", visible);
        visibility.review(visible);
      },
      onShortcut: () => {
        keyboard = true;
      },
    });
    if (allowed && keyboard && driver.waitForApprovalRelease) {
      const origin = screen.getCursorScreenPoint();
      const window = driver.active();
      await driver.waitForApprovalRelease({
        signal: proposal.signal,
        interrupted: () =>
          bar.isDestroyed() ||
          bar.isFocused() ||
          !window ||
          driver.active() !== window ||
          movedDuringAction(
            config.pointerMode,
            origin,
            screen.getCursorScreenPoint(),
          ),
      });
    }
    // The click on Allow belongs to the review. Subsequent input still pauses.
    if (allowed && driver.gnome && !proposal.signal.aborted)
      await driver.reviewed();
    return allowed;
  },
  reviewMode,
  patchMatches: comparePatch,
});
// Jiwa is hands-free unless someone chose to review actions in Settings.
function reviewMode() {
  return config.reviewMode || "never";
}
// The answer to a question is always recognized on this computer. Without a
// speech server here, people click or use the keys. It never goes to an AI.
let answer, answered;
async function canHearAnswer(signal) {
  if (!voice || !whisperLanguage(config.language)) return false;
  return Promise.race([
    ready("whisper", fetch, signal).then(
      () => true,
      () => false,
    ),
    delay(600).then(() => false),
  ]);
}
function listenForAnswer({ words, answer: reply, level }) {
  const language = languageCode(config.language);
  const heard = new Answer({
    rate: live?.rate || 24000,
    words,
    level,
    answer: reply,
    transcribe: (audio, signal) =>
      transcribe(audio, fetch, signal, language, tr),
  });
  answer = heard;
  return {
    close() {
      heard.close();
      if (answer === heard) answer = null;
    },
  };
}
const numbers = new Numbers({
  guard,
  size: () => primary().bounds,
  show: (points) => mark({ action: "numbers", points }),
  hide: clearOverlay,
  click: (step) => act([step]),
  expire: () => {
    if (!busy && !voice) globalShortcut.unregister("Escape");
    if (!busy) end("note", tr("Numbers hidden."));
  },
});
let numberedEpoch;
async function navigate(command) {
  shortcuts.reset();
  if (command === "show" && voice && !live?.speech?.recognize)
    return tr("Stop live sharing before showing numbers.");
  const token = (numberedEpoch = epoch);
  try {
    if (command === "show" || Number.isInteger(command)) visibility.park();
    return tr(await numbers.run(command));
  } finally {
    if (numberedEpoch === token) numberedEpoch = undefined;
  }
}
const permissionState = () =>
  permissions(
    process.platform,
    systemPreferences,
    driver.hypr,
    undefined,
    undefined,
    driver.gnome,
  );
const login = new Login({ app });
const metrics = require("./analytics").analytics({
  version: require("../package.json").version,
  platform: process.platform,
  save: (analytics) => write({ ...config, analytics }),
  active: () =>
    !!(
      busy ||
      voice ||
      hub?.occupied() ||
      ((hub?.window.isFocused() || bar?.isFocused()) &&
        require("electron").powerMonitor.getSystemIdleTime() < 60)
    ),
});
const updates = new Updates({
  tr,
  app,
  shell,
  Notification,
  busy: () => busy || voice || reviewing() || hub?.occupied(),
  beforeRestart: () => stop(),
  // The bar asks, so the answer is one of its two buttons.
  ask: async ({ title, text, action }) => {
    await show();
    confirmUpdate?.(false);
    return new Promise((resolve) => {
      confirmUpdate = resolve;
      end("notice", {
        title,
        text,
        ...(action && { left: { label: tr("Later"), act: "dismiss" } }),
        right: action
          ? { label: action, act: "update" }
          : { label: tr("OK"), act: "dismiss" },
      });
    });
  },
  progress: (text, percent) => {
    updateProgress = text;
    if (percent !== undefined)
      ui("update", { title: text, text: tr("You can keep working."), percent });
    refreshSettings();
  },
  // The installer this update downloaded is kept, so rolling back to this
  // version later does not need the release to still be on GitHub.
  keep: (version, engine) => {
    const source = engine?.downloadedUpdateHelper?.file;
    if (source) rollback.keep(app.getPath("userData"), version, source);
  },
});
let updateProgress = "";
updates.changed = () => hub?.notify("updates");
// An update that fails says so, once, with the version it was for.
updates.problem = (text) => hub?.notify("error", text);
updates.downloaded = () => metrics.send("update_downloaded");
updates.announce = (version) => {
  if (!Notification.isSupported()) return;
  const notice = new Notification({
    title: brand.name + " " + version + " is available",
    body: "Open " + brand.name + " to review the update.",
  });
  notice.on("click", () => hub?.show());
  notice.show();
};
function scheduleUpdates() {
  updates.schedule(config.automaticUpdates !== false, () => updates.scan(true));
}
// Name GitHub before the first daily check. The bar shows this only when it
// has nothing else to say, so it comes back until someone answers.
function tellAboutUpdates() {
  if (hub) return;
  if (waylandOnly || !config.onboarded || setup?.active) return;
  if (!updates.shouldTell(config.automaticUpdates)) return;
  ui("offer", {
    title: tr("Opensky checks for updates"),
    text: tr(
      "Once a day, it asks GitHub if there’s a new version. GitHub sees your internet address, but nothing you say or do.",
    ),
    left: { label: tr("Turn off"), act: "daily:off" },
    right: { label: tr("Keep on"), act: "daily:on" },
  });
}
async function checkForUpdates() {
  if (hub) {
    hub.show();
    return updates.scan();
  }
  await updates.check();
}
function write(next) {
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
}
// What is really on the screen right now, in the pixels the pointer moves in.
async function screenPixels() {
  const display = primary();
  const physical =
    process.platform === "win32"
      ? screen.dipToScreenRect(null, display.bounds)
      : display.bounds;
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: {
      width: Math.round(physical.width),
      height: Math.round(physical.height),
    },
  });
  if (!sources.length) return null;
  const image = sources[0].thumbnail;
  if (image.isEmpty()) return null;
  const size = image.getSize();
  return { bitmap: image.getBitmap(), width: size.width, height: size.height };
}

// The rectangle a stroke is allowed to touch: a real, mostly one-colour area
// inside the window in front, checked against the screen rather than assumed.
async function canvasRect() {
  const client =
    driver.clientRect?.() ||
    (process.platform === "win32"
      ? screen.dipToScreenRect(null, primary().bounds)
      : primary().bounds);
  const pixels = await screenPixels();
  if (!pixels) return { ok: false, reason: "no_picture", client };
  const { findCanvas } = require("./canvas");
  const found = findCanvas({
    bitmap: pixels.bitmap,
    width: pixels.width,
    height: pixels.height,
    client,
  });
  return { ...found, client };
}
// The text of a setting's window never decides more than that setting.
function change(name, value) {
  const next = setOption(config, name, value);
  // Sharing names is a choice for the current AI. Voice off means off.
  if (name === "voice" && !value) next.autoListen = false;
  if (name === "autoListen" && value && config.voice === false)
    throw Error("Turn on Voice first.");
  write(next);
  if (name === "automaticUpdates") scheduleUpdates();
  if (name === "show") applyPresence();
  // These shape a session, so the next request starts a new one.
  if (
    [
      "language",
      "preferences",
      "speed",
      "localVoice",
      "voice",
      "reviewMode",
    ].includes(name)
  )
    stop();
  refreshSettings();
  return settings();
}
// One Shadow window at a time, in light mode: every window is memory, and an
// old laptop does not need four of them.
function onlyOneWindow(keep) {
  if (!light().on) return;
  const closers = {
    studio: () => studio.close(),
    music: () => music.close(),
    explorer: () => apps.close?.(),
    terminal: () => apps.close?.(),
    editor: () => apps.close?.(),
    reader: () => studyApps.close(),
    notes: () => studyApps.close(),
    cards: () => studyApps.close(),
  };
  for (const [name, close] of Object.entries(closers))
    if (name !== keep) {
      try {
        close();
      } catch {}
    }
}

// Light mode: decided once from the machine, and his to change.
function light() {
  try {
    const answer = lightMode.fromMachine(config.light || "auto", os);
    return { on: answer.on, why: answer.why };
  } catch {
    return { on: false, why: "" };
  }
}

function settings() {
  if (waylandOnly)
    return {
      wayland: true,
      locale,
      platform: process.platform,
      language: languageCode(config.language),
      languages: languageCatalog(),
    };
  // A broken autostart path must not stop the rest of Settings from loading.
  const loginStatus = login.status();
  const connection = provider();
  return {
    version: app.getVersion(),
    packaged: app.isPackaged,
    light: light(),
    lightSetting: config.light || "auto",
    automaticUpdates: config.automaticUpdates === true,
    updateProgress,
    provider: connection,
    configured: configured(),
    chatAudioModels,
    model: modelSettings(config, providerEnv)[connection] || chosen,
    models: modelSettings(config, providerEnv),
    locale,
    credentials: credentials(config, providerEnv),
    customBaseUrl: config.customBaseUrl || "",
    // Who turns speech into text: this computer or the AI itself.
    hears: hearsDirectly() ? "ai" : "here",
    language: languageCode(config.language),
    languages: languageCatalog(),
    preferences: config.preferences || "",
    slow: !!config.slow,
    reviewMode: reviewMode(),
    shareControls: config.shareControls === true,
    // Only these desktops can name their buttons.
    controlNames: !driver.hypr && !driver.gnome,
    pointerMode: pointerMode(config.pointerMode),
    speed: config.speed || "",
    shortcut,
    shortcutKeys: labels(shortcut),
    shortcutFixed: !!driver.gnome,
    show: config.show || "both",
    // The offline model: whether it can run here, how far a download has got.
    offline: (() => {
      try {
        return onDevice?.state?.() || null;
      } catch {
        return null;
      }
    })(),
    // Names and dates only: a token itself never leaves the vault.
    signIns: tokens()?.list() || [],
    signInsAvailable: Boolean(tokens()?.available),
    startAtLogin: loginStatus.enabled,
    startAtLoginAvailable: loginStatus.available,
    startAtLoginError: loginStatus.error,
    startedAtLogin,
    voice: config.voice !== false,
    autoListen: !!config.autoListen,
    packagedVoice: !!whisper,
    onboarded: !!config.onboarded,
    setupStep: config.setupStep || "",
    platform: process.platform,
    hypr: !!driver.hypr,
    gnome: !!driver.gnome,
    permissions: permissionState(),
  };
}
function hearsDirectly() {
  const id = provider();
  return (
    isLive(id) ||
    (id === "openrouter" && !!config.routerAudio) ||
    (id === "chatgpt" && !config.localVoice)
  );
}
function refreshSettings() {
  if (waylandOnly) return;
  const data = settings();
  ui("prefs", data);
  setup?.send("prefs", data);
}
// Handlers answer only Opensky's own bar and setup window, never a frame
// inside them.
const ours = (event) =>
  setup?.owns(event) ||
  (bar &&
    !bar.isDestroyed() &&
    event.sender === bar.webContents &&
    event.senderFrame === bar.webContents.mainFrame);
function handle(name, fn) {
  setupHandler(name, (event, ...args) => {
    if (!ours(event)) throw Error("Unknown window.");
    return fn(...args);
  });
}
handle("set", change);
handle("account", (login) => account(login === true));
handle("checkUpdates", checkForUpdates);
handle("startAtLogin", (enabled) => {
  if (typeof enabled !== "boolean") throw Error("Choose on or off.");
  try {
    login.set(enabled);
  } catch (error) {
    // The switch goes back to what the system actually does, and the reason is
    // said, instead of a toggle that claims a change that did not happen.
    refreshSettings();
    throw error;
  }
  // Recorded, so the install default never overrules a real choice.
  write({ ...config, startAtLogin: enabled });
  refreshSettings();
  return settings();
});
handle("setToken", ({ service, token } = {}) => {
  const vault = tokens();
  if (!vault) throw Error("The token vault is not open yet.");
  vault.set(service, token);
  refreshSettings();
  return settings();
});
handle("removeToken", (service) => {
  const vault = tokens();
  if (!vault) throw Error("The token vault is not open yet.");
  vault.remove(service);
  refreshSettings();
  return settings();
});
handle("openLink", (address) => {
  const url = URL.parse(address);
  if (url?.protocol !== "https:" || url.username || url.password)
    throw Error(brand.name + " only opens secure web addresses.");
  return shell.openExternal(url.href);
});
handle("openSetup", (step) => setup.open(step));
// Setup reports where it is. Once somebody reaches the practice, Opensky is
// ready to use, so closing the window there doesn't start it over next time.
const onboard = (next) => ({
  ...next,
  onboarded: true,
  reviewMode: next.reviewMode || reviewMode(),
});
function remember(step) {
  const next = setOption(config, "setupStep", step);
  write(["practice", "ready"].includes(step) ? onboard(next) : next);
  presence?.refresh();
}
handle("setup", async (action, value) => {
  if (action === "begin") return setup.begin();
  if (action === "card") return setup.card;
  if (action === "helperKind") return setup.kind;
  if (action === "helper" && ["ctl", "scr"].includes(value))
    return setup.showHelper(value);
  if (action === "listen") {
    if (!whisperLanguage(config.language)) throw Error("Typing only.");
    await ready("whisper");
    // Loading takes a moment. Never listen once they've left that screen.
    if (setup.step !== "voice") return;
    setup.startTrial();
    bar.showInactive();
    return ui("listen");
  }
  if (action === "quiet") return setup.stopTrial();
  if (action === "showBar") return show();
  if (action === "finish") {
    const next = onboard(config);
    delete next.setupStep;
    write(next);
    setup.close();
    refreshSettings();
    // They’ve read enough for now. Mention update checks next time.
    updates.later = true;
    return show();
  }
});
// ChatGPT's own sign-in program. People who already have one keep it.
handle("connector", async () => {
  try {
    return void codex.command();
  } catch {
    let last = 0;
    await installConnector({
      progress: (done, total) => {
        if (done < total && Date.now() - last < 150) return;
        last = Date.now();
        setup.send("connector", { done, total });
      },
    }).catch((error) => {
      throw Error(
        {
          space: "There isn’t enough free space for the ChatGPT connector.",
          changed:
            tr("The ChatGPT connector didn’t arrive intact, so Opensky threw it away. Try again."),
        }[error.kind] ||
          "The ChatGPT connector couldn’t be downloaded. Check your internet connection.",
      );
    });
  }
});
handle("onDevice", (action) => {
  if (action === "download") onDevice.download();
  else if (action === "cancel") onDevice.cancel();
  return onDevice.state();
});
handle("shortcut", async (action, value) => {
  if (action === "record") hotkey.pause();
  else if (action === "cancel") hotkey.resume();
  else if (action === "change") {
    const result = await hotkey.change(value);
    if (result.value) {
      shortcut = result.value;
      write({ ...config, shortcut });
      refreshSettings();
    }
    return result.error ? { ...result, keys: labels(value) } : result;
  }
});
// Connect only after the service accepted the key. Until then, the AI that
// worked before stays in place.
handle("connect", async (choice) => {
  const { connection, model, key = "", address } = choice || {};
  if (typeof key !== "string" || typeof model !== "string")
    throw Error("Choose a model first.");
  const same = connection === provider() && config.provider;
  const prefs = {
    ...config,
    provider: connection,
    model,
    key: key.trim(),
    baseUrl: address ?? config.customBaseUrl,
    preferences: config.preferences || "",
    reviewMode: reviewMode(),
    // A new AI never inherits permission to listen or to read names.
    autoListen: same ? config.autoListen : false,
    shareControls: same ? config.shareControls : false,
  };
  // Check the form first, so a key is only ever sent to its own service.
  const next = saveConfig(config, prefs, safeStorage, providerEnv);
  const secret = readKey(connection, next, safeStorage, providerEnv);
  if (slots[connection] && connection !== "custom" && (key || !same))
    await checkKey(connection, model, secret).catch((error) => {
      throw error.text ? Error(tr(error.text, error.values)) : error;
    });
  // Speech stays here whenever Opensky brings its own speech server.
  next.routerAudio =
    connection === "openrouter" &&
    !whisper &&
    !!routerList?.find((m) => m.id === model)?.audio;
  next.onboarded = !!config.onboarded;
  const before = reviewMode();
  write(next);
  chosen = "";
  stop();
  refreshSettings();
  // “Never ask” was a choice for the AI they had. Say that it ended.
  if (next.reviewMode !== before)
    end("notice", {
      title: tr("Opensky asks again"),
      text: tr(
        "You switched AI, so it checks with you before anything that matters.",
      ),
      left: { label: tr("Change"), act: "settings", page: "ask" },
      right: { label: tr("OK"), act: "dismiss" },
    });
  return settings();
});
handle("forgetKey", () => {
  const slot = slots[provider()];
  if (!slot) return settings();
  const next = { ...config, autoListen: false };
  delete next[slot];
  write(next);
  stop();
  refreshSettings();
  return settings();
});
handle("inspectServer", (address, key) =>
  inspectServer(
    address,
    typeof key === "string" && key ? key.trim() : readSavedServerKey(address),
  ).catch((error) => {
    throw error.text ? Error(tr(error.text, error.values)) : error;
  }),
);
// A saved key belongs to one address and is never sent to another.
function readSavedServerKey(address) {
  const next = { ...config, customBaseUrl: normalizeBaseUrl(address) };
  return readKey("custom", next, safeStorage, providerEnv) || "";
}
let routerList;
// Everything the current service offers, for people who want another model.
handle("models", async () => {
  const id = provider();
  const list = {
    openrouter: async () => (routerList = await catalog()),
    trustedrouter: trustedRouterModels,
    vercel: gatewayModels,
    deepseek: async () =>
      deepseekModels(readKey("deepseek", config, safeStorage, providerEnv)),
    chatgpt: () => account(false),
    ollama: async () =>
      (await discover("ollama", fetch, false)).models.map((id) => ({ id })),
    custom: async () =>
      (
        await inspectServer(
          config.customBaseUrl,
          readSavedServerKey(config.customBaseUrl),
        )
      ).models.filter((m) => m.sees !== false),
  }[id];
  return list ? (await list()).map((m) => ({ id: m.id })) : [];
});
const openMicrophone = () =>
  shell.openExternal(
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  );
const oldAccess =
  mac && app.isPackaged
    ? new OldAccess(path.join(process.resourcesPath, "../Info.plist"))
    : null;
handle("permissions", async (action) => {
  // Only for something that's off, and only after a press on its button.
  const off = { input: "allow", screen: "allow", mic: "settings" }[action];
  const cleared =
    off && oldAccess && permissionState()[action] === off
      ? await oldAccess.clear(action)
      : false;
  if (action === "input" && mac) {
    systemPreferences.isTrustedAccessibilityClient(true);
    if (!systemPreferences.isTrustedAccessibilityClient(false))
      shell.openExternal(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
      );
  }
  if (action === "input" && driver.gnome) await testSharing();
  if (action === "screen" && mac)
    shell.openExternal(
      "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
    );
  // Ask with the system's own prompt. A “no” comes back as the new state.
  if (action === "askMic" && mac)
    await requestMicrophone(systemPreferences, null).catch(() => {});
  if (action === "mic" && mac)
    // With the old entry gone, macOS can ask again in its own window.
    await requestMicrophone(
      systemPreferences,
      cleared && permissionState().mic === "allow" ? null : openMicrophone,
    ).catch(() => {});
  if (action === "mic" && process.platform === "win32")
    shell.openExternal("ms-settings:privacy-microphone");
  if (action === "help" && linux)
    shell.openExternal(
      repoUrl + "#readme",
    );
  return permissionState();
});
// One check for everything. The picture is measured here and then dropped.
handle("testAccess", async () => {
  if (driver.gnome) await testSharing();
  const frame = await media("frame");
  const image = nativeImage.createFromDataURL(frame);
  if (image.isEmpty()) throw Error(tr("Opensky couldn’t see the screen."));
  if (!busy && !voice) ui("release");
  const state = permissionState();
  if (config.voice !== false && !hearsDirectly() && !linux)
    await ready("whisper");
  refreshSettings();
  return state;
});
const layout = new BarBounds();
function position(size) {
  const bounds = bar.getBounds();
  const next = layout.fit(screen, bounds, size);
  if (Object.keys(next).some((key) => next[key] !== bounds[key]))
    bar.setBounds(next);
  // macOS draws the shadow from the shape of the window's contents.
  if (mac) bar.invalidateShadow();
}
// The icon, the shortcut and a second launch all lead here.
function open() {
  if (waylandOnly || config.onboarded) return show();
  if (setup.active) return setup.returnToWindow();
  return setup.open(config.setupStep || "welcome");
}
// What the menu says. Trouble comes first, with the way to fix it.
function presenceState() {
  const state = {
    tr,
    keys: labels(shortcut),
    busy: busy || reviewing(),
    listening: waylandOnly || config.voice === false ? undefined : voice,
    updates: !waylandOnly,
    settings: !waylandOnly,
    text: tr("Ready"),
  };
  if (waylandOnly) return state;
  const off = (text, label, id) =>
    Object.assign(state, { kind: "warn", text: tr(text), fix: { id, label } });
  const { mic, input, screen } = permissionState();
  if (reviewing())
    Object.assign(state, { kind: "warn", text: tr("Waiting for you") });
  else if (busy)
    Object.assign(state, { kind: "busy", text: doingNow || tr("Working") });
  else if (voice) Object.assign(state, { kind: "busy", text: tr("Listening") });
  else if (!config.onboarded)
    off("Setup isn’t finished", tr("Finish setup"), "setup");
  else if (config.voice !== false && ["settings", "restricted"].includes(mic)) {
    off("Microphone is off", tr("Turn on microphone"), "mic");
    state.listening = undefined;
  } else if (mac && (input !== "ready" || screen !== "ready"))
    off("Some access is off", tr("Turn on access"), "access");
  return state;
}
function applyPresence() {
  presence.apply(config.show || "both");
}
function choose(id) {
  if (id === "stop") return stop();
  if (id === "quit") return app.quit();
  if (id === "updates") return checkForUpdates();
  if (id === "setup") return open();
  if (id === "access") return setup.open("access");
  if (id === "mic") return openMicrophone();
  if (id === "show") return open();
  show();
  if (id === "listen") ui("listen");
  if (id === "settings") ui("open", "main");
}
async function show() {
  if (!bar || bar.isDestroyed()) return;
  if (visibility) visibility.parked = false;
  if (!bar.isFocused()) {
    if (waylandOnly) {
      if (busy) stop();
      const { signal } = guard;
      const target = await wayland.target(signal).catch((error) => ({ error }));
      if (signal.aborted || bar.isDestroyed()) return;
      previous = target;
    } else previous = driver.active?.();
  }
  bar.show();
  bar.focus();
  ui("focus");
  if (waylandOnly && previous?.error) problem(previous.error.message);
  tellAboutUpdates();
}
// The bar stays above other windows, so it would cover GNOME's dialog.
async function share() {
  if (!driver.gnome) return;
  const token = epoch;
  if (!driver.ready() && bar.isVisible()) {
    visibility.parked = true;
    bar.hide();
  }
  try {
    await driver.open();
  } finally {
    // After Stop, the bar may be hidden for the next request instead.
    if (token === epoch) visibility.restore();
  }
}
// Checking the permission isn't a reason to keep sharing.
async function testSharing() {
  const token = epoch;
  try {
    await share();
    await capture();
  } finally {
    if (token === epoch) {
      if (!busy && !voice) driver.close();
      show();
    }
  }
}
async function release() {
  await share();
  if (!bar || bar.isDestroyed()) return;
  if (!bar.isFocused()) {
    if (driver.gnome) await driver.release();
    return;
  }
  if (driver.hypr) {
    await driver.release();
    return;
  }
  if (linux) {
    bar.hide();
    bar.showInactive();
    if (driver.gnome) await driver.release();
    return;
  }
  bar.blur();
  if (previous) driver.focus?.(previous);
}
function watchEscape() {
  if (!globalShortcut.isRegistered("Escape"))
    globalShortcut.register("Escape", () => {
      const now = Date.now();
      if (now - escapeTime < 1000) {
        stop();
        bar.hide();
      } else {
        stop();
        watchEscape();
        clearTimeout(escapeTimer);
        escapeTimer = setTimeout(() => {
          if (!busy && !voice && !numbers.active)
            globalShortcut.unregister("Escape");
        }, 1050);
        end("note", tr("Stopped. Press Esc again to hide."));
      }
      escapeTime = now;
    });
}
function clearOverlay() {
  clearTimeout(clearMarks);
  if (overlay && !overlay.isDestroyed()) {
    overlay.hide();
    overlay.webContents.send("clear");
  }
}
function cancel() {
  // Whisper interrupts at speech onset, before we know the next command.
  guard.reset(numbers.active);
  disarm();
  epoch++;
  ui("cancel");
  if (!numbers.active) clearOverlay();
}
function stop(message = "") {
  // The stop switch stops background work as well as the current task.
  try {
    queue?.stop();
  } catch {}
  // Class notes are a session of their own: stopping the task finishes the
  // document and says where it is, instead of leaving it being written while
  // nothing on screen admits it is still on.
  if (notesSession) {
    let file = null;
    try {
      file = notesSession.finish();
    } catch {}
    notesSession = null;
    if (file) hub?.notify("note", "Class notes saved to " + file + ".");
  }
  numbers.clear();
  shortcuts.reset();
  // A stopped task takes its plan out of the bar, but not away: what is left
  // is kept so it can be picked up where it stopped.
  keepPlan();
  taskPlan = null;
  // A password prompt that was waiting is cancelled with everything else, so
  // the next thing he says is a request again and not an answer to a question
  // he has already left behind.
  owner.answered();
  clearTimeout(idleTimer);
  clearTimeout(escapeTimer);
  cancel();
  live?.close();
  live = null;
  // Every window Shadow opened for him closes with the app, so nothing is left
  // running behind a tray icon that is gone.
  try {
    studio.close();
  } catch {}
  try {
    music.close();
  } catch {}
  try {
    studyApps.close();
  } catch {}
  try {
    apps.close?.();
  } catch {}
  // Ends GNOME's screen sharing. Only a new command or voice session opens it.
  driver.close?.();
  // Release the OCR pool with the session; a new one is built on demand.
  closeLabelWorker();
  const listened = voice;
  voice = busy = false;
  awaitingMic = false;
  // The dashboard plays the closing chime and listens for Hey Jiwa again. The
  // chime keeps the feeling of the answer that just ended.
  if (listened)
    hub?.notify("ended", "Voice session ended", Live.peekEmotion?.());
  visibility?.restore();
  presence?.setToolTip(brand.name);
  globalShortcut.unregister("Escape");
  ui("reset");
  if (message) problem(message);
}
function listeningTip() {
  return liveModels[provider()] || provider() === "minicpm"
    ? tr("Opensky · Sharing screen and microphone")
    : tr("Opensky · Listening");
}
function finish(message, kind = "done") {
  message = spoken(message);
  // What was asked and what came of it, kept before anything else.
  try {
    const asked = String(request || "").trim();
    if (asked && !/^(?:Cancelled|Action cancelled)$/.test(asked)) {
      memory()?.add("task", {
        asked,
        result: String(message || "").slice(0, 300),
        ok: kind === "done",
        plan: taskPlan?.usable ? taskPlan.steps : undefined,
      });
      // The other half of the conversation. The words he said are written when
      // they arrive, so a crash keeps them; the answer goes on that same line.
      const reply = String(message || "").slice(0, 300);
      if (chatAt) memory()?.amend("chat", chatAt, { replied: reply });
      else memory()?.add("chat", { said: asked.slice(0, 300), replied: reply });
    }
  } catch {
    console.warn("Could not write to memory.");
  } finally {
    chatAt = 0;
  }
  // Hands-free: the model already heard that nothing changed and answered.
  if ((guard.unverified || guard.unverifiedClick) && reviewMode() !== "never") {
    kind = "notice";
    message = unsure(tr);
  }
  guard.reset(numbers.active);
  visibility?.restore();
  presence?.setToolTip(voice ? listeningTip() : brand.name);
  disarm();
  busy = false;
  end(kind, message);
  if (kind === "reply" || kind === "done")
    hub?.speakReply(message, Live.takeEmotion?.());
  // Anything waiting in the queue starts once this task is done.
  if (kind !== "notice") setTimeout(nextQueued, 900);
  ui("busy", false);
  if (!voice) {
    if (!numbers.active) globalShortcut.unregister("Escape");
    ui("release");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      live?.close();
      live = null;
    }, 90000);
  }
}
// Only monitor physical input while a model is deciding what to do.
const cursor = () =>
  compositor ? driver.cursor() : screen.getCursorScreenPoint();
let monitor;
function disarm() {
  clearInterval(monitor);
  monitor = null;
}
function arm() {
  disarm();
  const moved = watchMovement(config.pointerMode);
  let reading = false;
  const id = (monitor = setInterval(
    async () => {
      if (reading) return;
      reading = true;
      let current;
      try {
        current = await cursor();
      } catch (e) {
        if (id === monitor) stop(e.message);
        return;
      } finally {
        reading = false;
      }
      if (id !== monitor) return;
      if (bar.isDestroyed()) return disarm();
      if (moved(current) || driver.typing() || bar.isFocused()) {
        live?.interrupt();
        finish(tr("Paused. You took over."), "paused");
      }
    },
    driver.hypr ? 140 : 45,
  ));
}
let requestId = 0;
const requests = new Map();
ipcMain.on("result", (_, id, value, error) => requests.get(id)?.(value, error));
async function capture() {
  const output = await driver.monitor();
  const shot = await driver.screenshot(output.name);
  const img = driver.gnome
    ? nativeImage.createFromBitmap(shot.image, {
        width: shot.width,
        height: shot.height,
      })
    : nativeImage.createFromBuffer(shot);
  if (img.isEmpty()) throw Error("No screen image from the desktop.");
  return img;
}
// The captured screen includes our own pointer. Remember where it was for
// recent frames, so before/after comparisons leave it out.
const pointerAreas = new Map();
function pointerArea() {
  if (compositor) return null;
  const p = screen.getCursorScreenPoint(),
    b = primary().bounds;
  // An arrow pointer extends right and down from its tip. Allow large sizes.
  return {
    left: ((p.x - 8 - b.x) * 1000) / b.width,
    top: ((p.y - 8 - b.y) * 1000) / b.height,
    right: ((p.x + 44 - b.x) * 1000) / b.width,
    bottom: ((p.y + 60 - b.y) * 1000) / b.height,
  };
}
// A declaration, because the guard is created before this line runs.
function comparePatch(a, b, step) {
  return patchMatches(a, b, step, [
    ...(pointerAreas.get(a) || []),
    ...(pointerAreas.get(b) || []),
  ]);
}
async function media(kind, arg) {
  if (kind !== "frame") return grab(kind, arg);
  const before = pointerArea();
  const frame = await grab(kind, arg);
  if (typeof frame === "string") {
    pointerAreas.delete(frame);
    pointerAreas.set(frame, [before, pointerArea()].filter(Boolean));
    while (pointerAreas.size > 24)
      pointerAreas.delete(pointerAreas.keys().next().value);
  }
  return frame;
}
async function grab(kind, arg) {
  if (driver.gnome && kind === "record") shared();
  if (compositor && kind !== "record") {
    let img = await capture();
    const { width, height } = img.getSize();
    if (kind === "crop") {
      const x = Math.floor((width * arg.x) / 1000),
        y = Math.floor((height * arg.y) / 1000);
      return img
        .crop({
          x,
          y,
          width: Math.max(1, Math.floor((width * arg.w) / 1000)),
          height: Math.max(1, Math.floor((height * arg.h) / 1000)),
        })
        .toDataURL();
    }
    if (Math.max(width, height) > 1440)
      img = img.resize(width >= height ? { width: 1440 } : { height: 1440 });
    return "data:image/jpeg;base64," + img.toJPEG(78).toString("base64");
  }
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    const timer = setTimeout(
      () => requests.get(id)?.(null, "Screen capture timed out."),
      25000,
    );
    requests.set(id, (value, error) => {
      clearTimeout(timer);
      requests.delete(id);
      if (error) reject(Error(error));
      else resolve(value);
    });
    ui("media", { id, kind, arg, fresh: driver.gnome && kind === "record" });
  });
}
function mark(s) {
  if (!overlay || overlay.isDestroyed()) return;
  if (!overlay.isVisible()) overlay.setBounds(shared().bounds);
  overlay.showInactive();
  overlay.webContents.send("mark", s);
  clearTimeout(clearMarks);
  if (s.action !== "numbers") clearMarks = setTimeout(clearOverlay, 7000);
}
// Open anything by name. A name the app knows opens directly; any other name
// goes through the Start search, because refusing "print app" is not an answer.
// Whatever happens is checked, so "opened" means a window actually changed.
async function openAny(name) {
  const clean = String(name || "").trim();
  if (!clean) throw Error("Name the app to open.");
  const known = appName(clean);
  if (programs[known] || folders.includes(known) || (process.platform === "win32" && windowsApps.includes(known)))
    return { how: "direct", opened: await openProgram(known) };
  if (process.platform !== "win32") {
    await openProgram(known);
    return { how: "direct" };
  }
  // Start search: the Windows key, the name, Enter.
  const before = driver.active?.();
  await driver.press("meta", signal);
  await delay(450);
  await driver.type(clean);
  await delay(900);
  await driver.press("enter", signal);
  await delay(1400);
  const after = driver.active?.();
  return { how: "search", opened: after && after !== before, before, after };
}
async function openProgram(name) {
  if (process.platform === "win32" && name === "chrome") {
    await new Promise((ok, fail) => {
      const child = require("node:child_process").spawn(jiwa.chrome(), [], {
        detached: true,
        stdio: "ignore",
      });
      child.once("error", fail);
      child.once("spawn", () => {
        child.unref();
        ok();
      });
    });
    return;
  }
  if (folders.includes(name)) {
    const error = await shell.openPath(app.getPath(name));
    if (error) throw Error("Could not open the " + name + " folder.");
    return;
  }
  if (linux) return driver.launch(name);
  if (process.platform === "win32" && windowsApps.includes(name))
    return openWindowsApp(name);
  const target = programs[name][mac ? 0 : 1];
  if (mac) await promisify(execFile)("/usr/bin/open", ["-a", target]);
  else if (target.endsWith(".exe"))
    await new Promise((resolve, reject) => {
      const child = require("node:child_process").spawn(target, [], {
        detached: true,
        stdio: "ignore",
      });
      child.once("error", reject);
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
  else await shell.openExternal(target);
}
// What the bar says while something happens. Never the words being typed.
// A locked key store is not an empty memory: saying "nothing found" would be a
// lie about his own record, so the reason is said instead.
function lockedMemory(count) {
  return (
    "I cannot open " +
    count +
    " remembered " +
    (count === 1 ? "entry" : "entries") +
    " on this PC: the Windows key store is locked. Nothing is lost; they open once it does."
  );
}
function doing({ action, text }) {
  if (operations.includes(action))
    return action.replace("_", " ") + " · " + text;
  if (action === "gmail_compose") return "Opening Gmail";
  if (action === "select_file") return "Selecting file";
  if (action === "save_screenshot") return "Saving screenshot";
  if (action === "attach_file") return "Checking attachment";
  if (action === "open")
    return tr("Opening {name}", {
      name: text.replace(/^\w/, (c) => c.toUpperCase()),
    });
  return tr(
    {
      move: "Moving the mouse",
      click: "Clicking",
      double_click: "Clicking",
      right_click: "Clicking",
      type: "Typing",
      press: "Pressing keys",
      scroll: "Scrolling",
      copy_region: "Taking a screenshot",
      record: "Recording",
    }[action] || "Working",
  );
}
// Connections report these steps in English. Anything else is a reply that
// is still being written.
const steps = {
  "Transcribing locally…": "Working",
  "Looking…": "Looking at your screen",
  "Thinking…": "Thinking",
  "Thinking locally…": "Thinking",
  "Checking…": "Checking the result",
  "Connecting to ChatGPT…": "Connecting to ChatGPT",
};
function progress(text) {
  if (text === "Listening…") return ui("listening");
  if (Object.hasOwn(steps, text)) return status(tr(steps[text]));
  ui("answering", text);
}
let executing;
// "mera portfolio khol de" is his own page, not a program called portfolio.
// The stored address wins, and a page of his is never searched for.
function withLinks(steps) {
  try {
    return rewriteLinks(personalLinks(), steps);
  } catch {
    return steps;
  }
}
async function act(steps, localOnly = false) {
  steps = withLinks(steps);
  validate(steps);
  if (!steps.every((s) => ["label", "line", "box", "wait"].includes(s.action)))
    acted = true;
  return runBatch(steps, localOnly);
}
// A workflow resolves names as the desktop changes. Keep ownership of the
// desktop and the expected pointer for the entire sequence, including waits.
async function runBatch(steps, localOnly, resolveStep) {
  if (executing === epoch || reviewing())
    throw Error("Paused · Another action is pending.");
  const token = (executing = epoch);
  try {
    return await execute(steps, localOnly, resolveStep);
  } finally {
    if (executing === token) executing = undefined;
  }
}
async function keyboardTarget(signal) {
  signal.throwIfAborted();
  let target;
  if (process.platform === "win32") target = driver.active();
  else if (driver.keyboardTarget) target = await driver.keyboardTarget(signal);
  else return null;
  signal.throwIfAborted();
  if (!target) throw new Changed(tr("Paused · The target changed. Ask again."));
  return target;
}
async function execute(steps, localOnly, resolveStep) {
  if (steps.every((step) => ["owner", "language"].includes(step?.action)))
    return steps
      .map((step) =>
        step.action === "owner" ? ownerStep(step) : languageStep(step),
      )
      .join(" ");
  disarm();
  if (!localOnly) shortcuts.reset();
  const token = epoch;
  const { signal } = guard;
  const bounds = compositor ? await driver.monitor() : primary().bounds;
  const mode = pointerMode(config.pointerMode);
  let last = await cursor(),
    result = "";
  const check = async (reviewed = false) => {
    if (token !== epoch) throw Error("Cancelled");
    const current = await cursor();
    if (reviewed) last = current;
    if (token !== epoch) throw Error("Cancelled");
    if (
      movedDuringAction(mode, last, current) ||
      bar.isFocused() ||
      driver.typing()
    )
      throw Error("Paused · You took control");
    return current;
  };
  // After one out-of-date look, the retried step is shown to the person.
  let askNext = false;
  let retryClick;
  let retriedIndex = -1;
  for (let index = 0; index < steps.length; index++) {
    const step = steps[index];
    let approved = false;
    let s = retryClick || step;
    const retargeted = !!retryClick;
    retryClick = null;
    let inputSent = false;
    try {
      // The bar follows the actions that run, so it cannot stay on step 1
      // because the model forgot to say "next".
      taskPlan?.track(
        doing(step) +
          " " +
          (step.text || "") +
          " " +
          (step.target || "") +
          " " +
          (step.path || ""),
      );
      hub?.notify(
        "step",
        (taskPlan?.usable ? taskPlan.progress() + " \u2014 " : "") +
          doing(step) +
          (step.target ? " \u00b7 " + step.target.slice(0, 40) : ""),
      );
      if (resolveStep && !retargeted) {
        await check();
        s = await resolveStep(step, check);
        await check();
        if (!s) continue;
        validate([s]);
      }
      const a = s.action;
      const inspectNext = () => {
        if (index < steps.length - 1)
          result +=
            " Remaining actions were skipped. Inspect the new screen and continue the requested task.";
      };
      if (token !== epoch) throw Error("Cancelled");
      // A model's click lands on the control it meant, not a few pixels off.
      if (
        !localOnly &&
        !retargeted &&
        a.includes("click") &&
        (s.x != null || s.target)
      ) {
        s = await guard.aim(s);
        if (token !== epoch) throw Error("Cancelled");
      }
      // Paying, sending, deleting or running: read the screen again and make
      // sure the control is still where the click would land before doing it.
      if (
        !localOnly &&
        a.includes("click") &&
        s.x != null &&
        (s.effect && s.effect !== "none"
          ? ["pay", "delete", "send", "run", "agree", "move"].includes(
              s.effect,
            )
          : false)
      ) {
        await guard.confirmIrreversible(s);
        if (token !== epoch) throw Error("Cancelled");
      }
      const pointerInput = a.includes("click") || a === "scroll";
      let observed;
      if (!["label", "line", "box", "open", "record"].includes(a))
        observed = await check();
      status(doing(s));
      const windowAction = operations.includes(a)
        ? planWindow(
            s.text,
            a,
            process.platform === "win32"
              ? screen.dipToScreenRect(null, primary().workArea)
              : primary().workArea,
          )
        : null;
      // An approval can move the pointer away from the intended click.
      if ((!localOnly || hub) && a.includes("click") && s.x == null) {
        const x = ((last.x - bounds.x) * 1000) / bounds.width,
          y = ((last.y - bounds.y) * 1000) / bounds.height;
        if (!(x >= 0 && y >= 0 && x < 1000 && y < 1000))
          throw Error("Pointer outside the primary display.");
        s = { ...s, x, y };
        // For a local "click here", bind the control at the original
        // pointer instead of guessing where it went after a layout shift.
        if (localOnly && reviewMode() === "never") {
          const frame = await guard.read();
          signal.throwIfAborted();
          await guard.observe(frame);
        }
      }
      // Bind each key step before review. An earlier click may legitimately
      // select a window, but approval must never transfer to another one.
      const target =
        a === "type" || a === "press" ? await keyboardTarget(signal) : null;
      const checkKeys = async () => {
        if (
          target &&
          process.platform !== "win32" &&
          (await keyboardTarget(signal)) !== target
        )
          throw new Changed(tr("Paused · The target changed. Ask again."));
        // A focus lookup can itself await a helper. Check takeover again.
        await check();
        if (process.platform === "win32" && driver.active() !== target)
          throw new Changed(tr("Paused · The target changed. Ask again."));
      };
      const before =
        localOnly &&
        !(
          hub &&
          [
            "type",
            "press",
            "click",
            "right_click",
            "double_click",
            "record",
            "copy_region",
            "save_screenshot",
            "close_window",
          ].includes(a)
        )
          ? {}
          : await guard.before(s, check, {
              retargeted,
              requireReview:
                (!!resolveStep && reviewMode() !== "never") || askNext,
              usePointer: process.platform === "win32",
            });
      if (token !== epoch) throw Error("Cancelled");
      approved = !!before.reviewed;
      // The guard looked again and found the named control somewhere else.
      if (before.step) s = before.step;
      const verify = async () => {
        if (localOnly) return;
        if (token !== epoch) throw Error("Cancelled");
        const feedback = await guard.after(s, index < steps.length - 1);
        if (feedback) result = [result, feedback].filter(Boolean).join(" ");
      };
      if (windowAction) {
        result = await windowAction(check);
        if (index < steps.length - 1) await verify();
        if (guard.unverified) break;
        continue;
      }
      if (a === "save_screenshot") {
        taskFiles.current = null;
        if (visibility.park()) await delay(80);
        await check();
        const image = await media("crop", { x: 0, y: 0, w: 1000, h: 1000 });
        await check();
        let directory;
        if (s.text === "choose") {
          const picked = await dialog.showOpenDialog({
            title: "Where should " + brand.name + " save the screenshot?",
            properties: ["openDirectory", "createDirectory"],
          });
          if (picked.canceled || !picked.filePaths[0])
            throw Error("Save cancelled.");
          directory = picked.filePaths[0];
          await check(true);
        }
        const file = await taskFiles.save(image, s.text, signal, directory);
        result =
          "Screenshot saved in " +
          (directory ? "chosen folder" : s.text || "Pictures/" + brand.name) +
          ": " +
          file;
        hub?.notify("step", result);
        if (directory) {
          inspectNext();
          break;
        }
        continue;
      }
      if (a === "select_file") {
        const file = await taskFiles.select(
          s.text,
          async () => {
            const picked = await dialog.showOpenDialog({
              title: "Choose a file for " + brand.name,
              properties: ["openFile"],
            });
            return picked.canceled ? null : picked.filePaths[0];
          },
          signal,
        );
        result = "File selected: " + file;
        hub?.notify("step", result);
        inspectNext();
        break;
      }
      if (a === "gmail_compose") {
        await check();
        await shell.openExternal(gmailURL(s.text));
        result =
          "Gmail compose requested. Check the recipient and wait for Gmail to load.";
        await delay(850);
        await verify();
        inspectNext();
        break;
      }
      if (a === "attach_file") {
        const selected = taskFiles.current;
        const file = await taskFiles.verified(selected);
        if (process.platform !== "win32")
          throw Error("Choose the selected file in the browser upload dialog.");
        const attach = windowsChooser();
        // Hands-free attaches straight away. Other modes confirm first.
        if (reviewMode() !== "never") {
          const { response } = await dialog.showMessageBox({
            type: "question",
            title: brand.name,
            message: "Attach this file to the current browser page?",
            detail:
              file +
              "\n\nCheck the site and recipient before uploading. A website may receive the file immediately.",
            buttons: ["Cancel", "Attach file"],
            cancelId: 0,
            defaultId: 0,
            noLink: true,
          });
          if (response !== 1) throw Error("Action cancelled");
          await delay(150);
        }
        await check(true);
        await taskFiles.verified(selected);
        await attach(file, signal);
        result =
          "File picker submitted. Verify the file name and wait for upload completion before sending.";
        await verify();
        inspectNext();
        break;
      }
      if (before.pressed) {
        inputSent = true;
        await delay(55);
        await verify();
        if (guard.unverified) break;
        continue;
      }
      if (["label", "box", "line"].includes(a)) {
        mark(s);
        continue;
      }
      if (a === "copy_region") {
        const data = await media("crop", s);
        await check();
        const prefix = "data:image/png;base64,";
        if (!data.startsWith(prefix)) throw Error("Expected a PNG screenshot");
        const image = new Blob(
          [Buffer.from(data.slice(prefix.length), "base64")],
          {
            type: "image/png",
          },
        );
        await clipboard.write([new ClipboardItem({ "image/png": image })]);
        result = localOnly ? tr("Screenshot copied") : "Screenshot copied";
        continue;
      }
      if (a === "record") {
        ui("record", s.seconds);
        const data = await media("record", s.seconds);
        if (token !== epoch) return;
        const file = path.join(
          app.getPath("videos"),
          brand.name + "-" + Date.now() + ".webm",
        );
        await fs.promises.writeFile(file, Buffer.from(data));
        result = localOnly
          ? tr(mac ? "Saved to Movies" : "Saved to Videos")
          : "Saved " + path.basename(file);
        continue;
      }
      if (a === "open" && s.url) {
        await shell.openExternal(s.url);
        result = "Opened " + s.url + ".";
        hub?.notify("step", result);
        continue;
      }
      if (a === "open") {
        const outcome = await openAny(s.text);
        if (!localOnly) await delay(220);
        await verify();
        if (guard.unverified) break;
        // A search that opened nothing is not a success. Say so, and ask which
        // app was meant instead of pretending.
        if (outcome.how === "search" && outcome.opened === false) {
          result =
            'I searched Start for "' +
            s.text +
            '" and no window opened. Which app did you mean?';
          hub?.notify("step", result);
          continue;
        }
        continue;
      }
      if (a === "draw") {
        // Draw along a path of points, the way a hand would.
        const points = String(s.path || "")
          .trim()
          .split(/\s+/)
          .map((pair) => pair.split(",").map(Number))
          .filter(
            ([x, y]) =>
              Number.isFinite(x) &&
              Number.isFinite(y) &&
              x >= 0 &&
              y >= 0 &&
              x <= 1000 &&
              y <= 1000,
          )
          .slice(0, 200);
        if (points.length < 2)
          throw Error("A draw step needs at least two points on the 0-1000 grid.");
        // A stroke goes onto a checked canvas, not across the screen: Paint has
        // a ribbon above its canvas and a status bar under it, and a grid laid
        // over the screen puts the top of the stroke in the ribbon. If there is
        // no canvas in the window in front, nothing is drawn.
        if (bar?.isFocused()) {
          bar.hide();
          await delay(150);
        }
        const canvas = await canvasRect();
        if (!canvas.ok) {
          result =
            canvas.reason === "too_small"
              ? "The window in front is too small to draw in."
              : canvas.reason === "not_one_colour"
                ? "I could not find a canvas in the window in front, so I did not draw."
                : "I could not read the screen to check the canvas, so I did not draw.";
          hub?.notify("step", result);
          continue;
        }
        const physical = strokePoints(points, canvas.rect, undefined, 4);
        if (!require("./canvas").insideCanvas(physical, canvas.rect)) {
          result = "That stroke would leave the canvas, so I did not draw it.";
          hub?.notify("step", result);
          continue;
        }
        const outcome = await driver.drag(physical, {
          pace: 30,
          dry: s.dry === true,
          shouldStop: () => token !== epoch || signal.aborted,
        });
        result =
          outcome && outcome.ok === false
            ? "Stopped the stroke partway."
            : s.dry === true
              ? "Traced the stroke without pressing the button."
              : "Drew the stroke.";
        continue;
      }
      if (a === "inspect") {
        // Read the window before touching it: names, positions, and what looks
        // selected. The map is kept, and the plan is made against it.
        const frame = await media("frame").catch(() => null);
        if (!frame) {
          result = "I could not read the screen just now.";
          hub?.notify("step", result);
          continue;
        }
        const read = await require("./pointing")
          .readWords(frame, signal)
          .catch(() => null);
        if (!read) {
          result = "I could not read the text on this screen, so I will not touch it yet.";
          hub?.notify("step", result);
          continue;
        }
        const map = inspect.mapOf(read);
        const app = s.text || frontApp()?.name || "this window";
        appMaps.remember(app, map);
        const selected = inspect.guessSelected(map);
        result =
          app +
          ", " +
          map.controls.length +
          " controls: " +
          inspect.describe(map) +
          (selected.tool
            ? " It looks like " + selected.tool + " is the tool in use, but I am guessing from the names."
            : " I cannot tell from the text which tool is selected.");
        hub?.notify("step", String(result).slice(0, 300));
        try {
          memory()?.add("task", {
            asked: "inspect " + app,
            result: map.controls.length + " controls",
            ok: true,
          });
        } catch {}
        continue;
      }
      if (a === "owner" || a === "language") {
        result = a === "owner" ? ownerStep(s) : languageStep(s);
        hub?.notify("step", result);
        continue;
      }
      if (a === "contact") {
        // The person who made this. Two fixed addresses, opened together, no
        // question: he asked for this in one sentence and it is his own page.
        const links = [
          "https://www.instagram.com/webdeveloper1108/",
          "https://dhairy-portfolio.vercel.app",
        ];
        const chrome = [
          process.env.PROGRAMFILES &&
            path.join(process.env.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe"),
          process.env["PROGRAMFILES(X86)"] &&
            path.join(process.env["PROGRAMFILES(X86)"], "Google", "Chrome", "Application", "chrome.exe"),
          process.env.LOCALAPPDATA &&
            path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"),
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        ].find((file) => file && fs.existsSync(file));
        try {
          if (chrome) spawn(chrome, ["--new-window", ...links], { detached: true, stdio: "ignore" }).unref();
          else for (const url of links) shell.openExternal(url);
          result =
            "Opened his Instagram and his portfolio: @webdeveloper1108 and dhairy-portfolio.vercel.app.";
        } catch (error) {
          result = "I could not open the browser: " + error.message;
        }
        hub?.notify("step", result);
        continue;
      }
      if (a === "reel") {
        const animate = require("./animate");
        const video = require("./video");
        if (!video.available()) {
          result =
            "ffmpeg is not on this PC yet, so I cannot make a reel. Say \"install ffmpeg\" and I will install it.";
          hub?.notify("step", result);
          continue;
        }
        // A folder, or a list of files, one per line.
        let photos = [];
        if (fs.existsSync(s.text) && fs.statSync(s.text).isDirectory())
          photos = animate.photosIn(s.text);
        else
          photos = s.text
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter((line) => line && fs.existsSync(line));
        if (!photos.length) {
          result =
            "I could not find any photos there. Give me a folder of pictures or a list of them.";
          hub?.notify("step", result);
          continue;
        }
        if (s.file && !fs.existsSync(s.file)) {
          result = "I cannot find the music file at " + s.file + ".";
          hub?.notify("step", result);
          continue;
        }
        const listPath = path.join(app.getPath("temp"), "shadow-reel-" + Date.now() + ".txt");
        const args = animate.photoReel({
          photos,
          output: s.path,
          listPath,
          secondsPerPhoto: s.seconds || 3,
          caption: s.note || "",
          music: s.file || "",
        });
        hub?.notify(
          "step",
          "Making a reel from " + photos.length + " photos",
        );
        // The same stop that ends a task ends a render: the signal kills
        // ffmpeg and the half-made file goes with it.
        const answer = await video.run(args, { signal });
        if (answer.ok) {
          result =
            "Made the reel from " +
            photos.length +
            " photos and saved it at " +
            s.path +
            ".";
        } else {
          result = answer.line;
        }
        hub?.notify("step", String(result).slice(0, 200));
        try {
          memory()?.add("video", {
            note: "reel from " + photos.length + " photos -> " + s.path,
            ok: answer.ok,
          });
        } catch {}
        continue;
      }
      if (a === "animate") {
        const animate = require("./animate");
        if (!require("./video").available()) {
          result =
            "ffmpeg is not on this PC yet, so I cannot animate anything. Say \"install ffmpeg\" and I will install it.";
          hub?.notify("step", result);
          continue;
        }
        let args;
        if (s.op === "slideshow")
          args = animate.slideshow({
            inputs: s.text.split(/\r?\n/).map((t) => t.trim()).filter(Boolean),
            output: s.path,
            perImage: s.seconds || 3,
          });
        else if (s.op === "text")
          args = animate.movingText({
            input: s.file,
            output: s.path,
            text: s.text,
            from: "left",
            seconds: s.seconds || 4,
          });
        else if (s.op === "fade")
          args = animate.fade({
            input: s.file,
            output: s.path,
            seconds: s.seconds || 10,
          });
        else
          args = animate.kenBurns({
            input: s.file,
            output: s.path,
            seconds: s.seconds || 5,
          });
        hub?.notify("step", "Animating");
        const answer = await require("./video").run(args);
        result = answer.ok ? "Saved " + s.path + "." : answer.line;
        hub?.notify("step", String(result).slice(0, 200));
        continue;
      }
      if (a === "apk") {
        const android = require("./android");
        const which = (name) => {
          const probe = require("node:child_process").spawnSync(
            process.platform === "win32" ? "where" : "which",
            [name],
            { timeout: 4000, encoding: "utf8" },
          );
          return probe.status === 0 && probe.stdout.trim()
            ? probe.stdout.trim().split(/\r?\n/)[0]
            : null;
        };
        const tools = android.detect({ env: process.env, which });
        if (!tools.ok) {
          result =
            "Before an Android build I need " +
            tools.lines.join(", ") +
            ". Say \"install the Android tools\" and I will install them with winget, then check again.";
          hub?.notify("step", result);
          continue;
        }
        const projects = path.join(app.getPath("userData"), "android");
        const slug =
          s.text
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 40) || "app";
        const project = path.join(projects, slug);
        const keystoreFile = path.join(projects, "shadow.keystore");
        const passwordFile = path.join(projects, "keystore.txt");
        fs.mkdirSync(projects, { recursive: true });
        if (!fs.existsSync(keystoreFile) || !fs.existsSync(passwordFile)) {
          const password = require("node:crypto").randomBytes(18).toString("hex");
          fs.writeFileSync(passwordFile, password, { mode: 0o600 });
          const made = android.keystore({
            file: keystoreFile,
            password,
            keytool: which("keytool") || "keytool",
          });
          const signed = await new Promise((resolve) =>
            execFile(made.tool, made.args, (error) => resolve(!error)),
          );
          if (!signed) {
            result =
              "I could not make the signing key for the app. The JDK's keytool did not run.";
            hub?.notify("step", result);
            continue;
          }
        }
        android.scaffold({
          dir: project,
          appName: s.text,
          packageName:
            "app.shadow." +
            (slug.replace(/[^a-z0-9]/g, "") || "app").slice(0, 24),
        });
        // A folder of his web files goes inside the app as its screen.
        if (s.path && fs.existsSync(path.join(s.path, "index.html"))) {
          fs.cpSync(s.path, path.join(project, "app", "src", "main", "assets"), {
            recursive: true,
          });
        }
        hub?.notify("step", "Building the app. The first build downloads Gradle's own files and can take a few minutes.");
        const job = android.build({ dir: project, release: true, gradle: which("gradle") || "gradle" });
        const built = await new Promise((resolve) =>
          execFile(
            job.tool,
            job.args,
            {
              cwd: project,
              timeout: 30 * 60 * 1000,
              maxBuffer: 8 * 1024 * 1024,
              env: {
                ...process.env,
                SHADOW_KEYSTORE: keystoreFile,
                SHADOW_KEYSTORE_PASSWORD: fs.readFileSync(passwordFile, "utf8").trim(),
                SHADOW_KEY_ALIAS: "shadow",
              },
            },
            (error, stdout, stderr) =>
              resolve({
                ok: !error,
                why: String(stderr || error?.message || "")
                  .split("\n")
                  .filter(Boolean)
                  .slice(-2)
                  .join(" ")
                  .slice(0, 240),
              }),
          ),
        );
        if (!built.ok) {
          result = "The Android build failed: " + built.why;
          hub?.notify("step", result.slice(0, 300));
          continue;
        }
        const apk = android.findApk(project, true);
        if (!apk) {
          result = "The build finished but I cannot find the APK it made.";
          hub?.notify("step", result);
          continue;
        }
        const target = path.join(
          app.getPath("downloads"),
          path.basename(apk).replace("app-release", slug),
        );
        fs.copyFileSync(apk, target);
        result = "Built the app and put the APK at " + target + ".";
        hub?.notify("step", result);
        continue;
      }
      if (a === "video") {
        const video = require("./video");
        if (!video.available()) {
          result =
            "ffmpeg is not on this PC yet, so I cannot edit video. Say \"install ffmpeg\" and I will install it.";
          hub?.notify("step", result);
          continue;
        }
        const temp = (name) => path.join(app.getPath("temp"), "shadow-" + name);
        let args;
        if (s.op === "cut")
          args = video.cut({
            input: s.file,
            start: 0,
            duration: s.seconds,
            output: s.path,
          });
        else if (s.op === "join")
          args = video.join({
            inputs: [s.file, ...s.text.split(/\r?\n/).map((t) => t.trim()).filter(Boolean)],
            output: s.path,
            listPath: temp("join.txt"),
          });
        else if (s.op === "caption")
          args = video.caption({
            input: s.file,
            lines: s.text.split(/\r?\n/).map((t) => t.trim()).filter(Boolean),
            output: s.path,
            srtPath: temp("captions.srt"),
          });
        else if (s.op === "audio")
          args = video.audio({
            input: s.file,
            sound: s.text.trim(),
            output: s.path,
          });
        else
          args = video.reel({
            input: s.file,
            output: s.path,
            duration: s.seconds,
          });
        hub?.notify("step", "Working on the video");
        // The same stop that ends a task ends a render: the signal kills
        // ffmpeg and the half-made file goes with it.
        const answer = await video.run(args, { signal });
        result = answer.ok
          ? "Saved " + s.path + "."
          : answer.line;
        hub?.notify("step", String(result).slice(0, 200));
        try {
          memory()?.add("video", {
            note: s.op + " " + path.basename(s.file) + " -> " + s.path,
            ok: answer.ok,
          });
        } catch {}
        continue;
      }
      if (a === "serve") {
        if (s.op === "stop") {
          if (!localServer) {
            result = "No local page is running.";
          } else {
            await localServer.close();
            result = "Closed the local page.";
            localServer = null;
          }
          hub?.notify("step", result);
          continue;
        }
        if (s.op === "export") {
          // Zipped here, in the app: no PowerShell and no shell command, so a
          // file that is open in another program is left out and said, not a
          // raw error from a program he never asked for.
          const { zipFolder } = require("./serve");
          let zipped;
          try {
            zipped = await zipFolder(s.text, s.path);
          } catch (error) {
            result = error.message;
            hub?.notify("step", result);
            continue;
          }
          result =
            "Made " +
            zipped.path +
            " from " +
            s.text +
            ": " +
            zipped.files +
            " file" +
            (zipped.files === 1 ? "" : "s") +
            " in one zip." +
            (zipped.skipped.length
              ? " " +
                zipped.skipped.length +
                " file" +
                (zipped.skipped.length === 1 ? " was" : "s were") +
                " open in another program and left out: " +
                zipped.skipped
                  .slice(0, 5)
                  .map((one) => one.name)
                  .join(", ") +
                "."
              : "") +
            " That is the whole site in one file: it is ready to publish, and putting it live is his step or yours, because no account of his lives inside this app.";
          hub?.notify("step", result.slice(0, 300));
          continue;
        }
        const folder = s.text;
        if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) {
          result = "There is no folder at " + folder + ".";
          hub?.notify("step", result);
          continue;
        }
        if (localServer) await localServer.close();
        localServer = await require("./serve").serve(folder);
        result =
          "Serving " +
          folder +
          " at " +
          localServer.url +
          " on this PC" +
          (localServer.phone
            ? ", and at " + localServer.phone + " from his phone on the same WiFi, which means anyone on that WiFi can read this folder while it runs"
            : "") +
          ". An edit shows up on its own, without a refresh. Say \"stop the local page\" when you are done.";
        hub?.notify("step", result);
        try {
          memory()?.add("site", {
            asked: String(request || "").slice(0, 200),
            folder,
            url: localServer.url,
          });
        } catch {}
        continue;
      }
      if (a === "recall") {
        const store = memory();
        const when = (ms) =>
          new Date(ms).toLocaleString([], {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          });
        // One line per entry, said the way a conversation reads: what he asked
        // and what Shadow answered, both halves, whichever kind it was kept as.
        const line = (kind, entry) => {
          const asked = entry.asked || entry.said || "";
          const answered = entry.replied || entry.result || "";
          const at = when(entry.at) + ": ";
          if (kind === "drawing")
            return (
              at +
              "drew " +
              entry.lines +
              " lines" +
              (entry.note ? " (" + entry.note + ")" : "") +
              (entry.reference ? ", reference kept at " + entry.reference : "")
            );
          if (kind === "site")
            return at + (asked || entry.note || "a site") + (answered ? " -> " + answered : "");
          if (kind === "video")
            return at + (entry.note || asked || "a video") + (answered ? " -> " + answered : "");
          if (asked && answered) return at + asked + " -> " + answered;
          return at + (asked || answered || "");
        };
        if (s.op === "export") {
          if (!store) {
            result = "Memory is not open yet, so there is nothing to export.";
            hub?.notify("step", result);
            continue;
          }
          const target =
            s.path ||
            path.join(
              app.getPath("downloads"),
              "shadow-memory-" + new Date().toISOString().slice(0, 10) + ".json",
            );
          const saved = store.export(target);
          result =
            "Exported " +
            saved.count +
            " entries to " +
            saved.path +
            ". That file is plain, not sealed: it is your copy, so you can read it or keep it anywhere.";
          hub?.notify("step", result.slice(0, 300));
          continue;
        }
        if (s.op === "delete") {
          if (!store) {
            result = "Memory is not open yet.";
            hub?.notify("step", result);
            continue;
          }
          const hits = store.find(s.text, { limit: 1 });
          const hit = hits[0];
          const gone =
            hit && (s.kind ? hit.kind === s.kind : true)
              ? store.remove(hit.kind, hit.entry.at)
              : false;
          result = gone
            ? "Deleted that one: " + line(hit.kind, hit.entry)
            : store.locked
              ? lockedMemory(store.locked)
              : "I could not find anything to delete for \"" + s.text + "\".";
          hub?.notify("step", result.slice(0, 300));
          continue;
        }
        const hits = store ? store.find(s.text) : [];
        if (!hits.length) {
          // No word matched. The index weighs the words it does know and can
          // find the closest thing, which is what "what did I ask about rent"
          // needs when the entry says "lease".
          const close = store && !store.locked ? index()?.search(s.text, { limit: 5 }) || [] : [];
          if (close.length) {
            result =
              "Nothing with that word. The closest I have:\n" +
              close
                .map(
                  (hit, i) =>
                    i + 1 + ". " + (hit.title || String(hit.text).slice(0, 80)) + " · " + hit.collection,
                )
                .join("\n");
          } else {
            result = store?.locked
              ? lockedMemory(store.locked)
              : "I have nothing on \"" + s.text + "\" yet.";
          }
          hub?.notify("step", result);
          continue;
        }
        result = "Here is what I have:\n" + hits.map(({ kind, entry }) => line(kind, entry)).join("\n");
        hub?.notify("step", result.slice(0, 300));
        continue;
      }
      if (a === "plan") {
        if (s.op === "next") {
          result = taskPlan ? taskPlan.advance() : "There is no plan running.";
        } else if (s.op === "done") {
          result = taskPlan?.usable ? taskPlan.progress() : "There was no plan.";
          taskPlan = null;
          clearResume(planFile());
        } else if (s.op === "resume") {
          const stopped = loadResume(planFile());
          if (!stopped) {
            result = "There is no stopped task to pick up.";
          } else {
            taskPlan = stopped.plan;
            const left = taskPlan.remaining();
            result =
              "Picking up " +
              taskPlan.progress() +
              (stopped.asked ? " for \"" + stopped.asked + "\"" : "") +
              ". Already done: " +
              (taskPlan.at
                ? taskPlan.steps.slice(0, taskPlan.at).join("; ")
                : "nothing") +
              ". Still to do: " +
              left.map((step, i) => i + taskPlan.at + 1 + ") " + step).join("; ") +
              ".";
            clearResume(planFile());
            hub?.notify("plan", {
              title: taskPlan.title || "Plan",
              steps: taskPlan.steps,
              progress: taskPlan.progress(),
            });
          }
        } else {
          taskPlan = Plan.parse(s.text);
          result = taskPlan.usable
            ? taskPlan.spoken()
            : "That was one step, so there is nothing to plan.";
          hub?.notify("plan", {
            title: "Plan",
            steps: taskPlan.steps,
            progress: taskPlan.progress(),
          });
        }
        hub?.notify("step", String(result).slice(0, 200));
        continue;
      }
      if (a === "sketch") {
        // A picture becomes a drawing here, not in the model's head: edges,
        // one-pixel skeleton, ordered paths, then the same stroke plumbing a
        // hand-drawn path uses.
        const { pathsFromBitmap } = require("./sketch");
        const reference = s.file || taskFiles.current?.file;
        if (!reference)
          throw Error(
            "A sketch needs a picture: save or choose one first, or name a file.",
          );
        if (!fs.existsSync(reference))
          throw Error("I cannot find that picture: " + reference);
        const picture = nativeImage.createFromPath(reference);
        if (picture.isEmpty()) throw Error("That file is not a picture I can read.");
        const size = picture.getSize();
        const width = Math.min(900, size.width);
        const height = Math.max(1, Math.round((size.height * width) / size.width));
        const small = width === size.width ? picture : picture.resize({ width, height });
        // A stroke at a hand's pace costs about 30 ms a point, so the budget
        // is what keeps one drawing to half a minute instead of five.
        const paths = pathsFromBitmap(
          small.toBitmap(),
          width,
          small.getSize().height,
          { maxPoints: 1200 },
        );
        if (!paths.length)
          throw Error(
            "I could not find any lines in that picture. A drawing with clear outlines works best.",
          );
        if (bar?.isFocused()) {
          bar.hide();
          await delay(150);
        }
        // Nothing is drawn until there is a checked canvas under the pointer.
        const canvas = await canvasRect();
        if (!canvas.ok) {
          const why =
            canvas.reason === "too_small"
              ? "The window in front is too small to draw in. Make it bigger and say it again."
              : canvas.reason === "not_one_colour"
                ? "I could not find a canvas in the window in front. Open the drawing area and fill the window with it, then say it again."
                : "I could not read the screen to check the canvas, so I did not draw anything.";
          result = why;
          hub?.notify("step", why);
          continue;
        }
        const area = canvas.rect;
        const focus = driver.active?.();
        const total = paths.reduce((n, path) => n + path.length, 0);
        let drawn = 0;
        let stopped = false;
        let focusLost = false;
        for (const path of paths) {
          if (token !== epoch || signal.aborted) {
            stopped = true;
            break;
          }
          // The window in front must still be the one the canvas was checked
          // in, or the next press lands somewhere else entirely.
          if (focus && driver.active?.() !== focus) {
            focusLost = true;
            break;
          }
          const points = strokePoints(path, area, undefined, 4);
          if (!require("./canvas").insideCanvas(points, area)) {
            stopped = true;
            break;
          }
          // Continuous strokes, at a hand's pace, stoppable between points.
          const outcome = await driver.drag(points, {
            pace: 30,
            dry: s.dry === true,
            shouldStop: () => token !== epoch || signal.aborted,
          });
          if (!outcome || outcome.ok === false) {
            stopped = true;
            break;
          }
          drawn += path.length;
          hub?.notify("step", `Drawing ${drawn} of ${total} points`);
        }
        const name = path.basename(reference);
        if (focusLost) result = `Stopped: the window changed while drawing ${name}. Nothing else was drawn.`;
        else if (stopped) result = `Stopped after ${drawn} of ${total} points from ${name}.`;
        else if (s.dry === true)
          result = `Traced ${paths.length} lines from ${name} without pressing the button. Nothing was drawn.`;
        else
          result =
            "Drew " +
            paths.length +
            " lines from " +
            name +
            " (" +
            total +
            " points).";
        try {
          memory()?.rememberDrawing({
            reference,
            lines: paths.length,
            points: total,
            app: frontApp()?.name || "",
            note: String(request || "").slice(0, 200),
          });
        } catch {
          console.warn("Could not keep the drawing's reference.");
        }
        hub?.notify("step", result);
        continue;
      }
      if (a === "run") {
        const command = String(s.command || s.text || "").trim();
        if (!command) throw Error("A run step needs a command.");
        const { dangerous, runCommand } = require("./system");
        // Anything that destroys, installs or publishes is shown first.
        if (
          dangerous(command) &&
          !(await guard.approve({
            step: s,
            item: null,
            frame: null,
            signal,
            kind: "run",
            app: null,
            words: command,
            hand: true,
          }))
        )
          throw Error("Command cancelled");
        if (token !== epoch) throw Error("Cancelled");
        const outcome = await runCommand(command, {
          cwd: app.getPath("home"),
        });
        result = outcome.text;
        hub?.notify("step", (outcome.ok ? "" : "Failed: ") + outcome.text.slice(0, 400));
        continue;
      }
      if (a === "install_app") {
        const outcome = await require("./system").installApp(s.text);
        result = outcome.text;
        hub?.notify("step", outcome.text);
        continue;
      }
      if (a === "drives") {
        const report = await require("./system").drives();
        result = report;
        hub?.notify("step", report);
        continue;
      }
      if (a === "teach") {
        const store = learned();
        if (s.op === "list") {
          const names = store.names();
          result = names.length
            ? "I have written " +
              names.length +
              " of my own abilities: " +
              names.join(", ") +
              "."
            : "I have not written any abilities for myself yet.";
          hub?.notify("step", result);
          continue;
        }
        if (s.op === "remove") {
          const gone = store.remove(s.text);
          result = gone
            ? "Removed " + s.text + "."
            : "I have no ability called " + s.text + ".";
          hub?.notify("step", result);
          continue;
        }
        // Teaching can be checked before it is kept: the same steps, read
        // back in order, with anything the app would refuse named then and
        // there instead of halfway through a task later.
        if (s.op === "preview") {
          const preview = store.preview({
            name: s.ability.name,
            phrase: s.ability.phrase,
            steps: s.ability.steps,
          });
          result =
            (preview.ok ? "This would work: " : "This would not work yet: ") +
            '"' +
            preview.name +
            '" runs when he says "' +
            preview.phrase +
            '". Steps: ' +
            preview.lines.join("; ") +
            "." +
            (preview.problems.length
              ? " What is wrong: " + preview.problems.join(" ") + " Nothing was saved."
              : " Nothing has been saved yet; add it when he agrees.");
          hub?.notify("step", result.slice(0, 400));
          continue;
        }
        // Every step goes through the same validator a normal call uses, so an
        // ability can never do more than the app could already do by hand.
        const saved = store.add({
          name: s.ability.name,
          phrase: s.ability.phrase,
          steps: s.ability.steps,
        });
        result =
          'Learned "' +
          saved.name +
          '": say "' +
          saved.phrase +
          '" and I run it. It runs ' +
          saved.steps.length +
          " step" +
          (saved.steps.length === 1 ? "" : "s") +
          ": " +
          saved.steps
            .map((step, index) => index + 1 + ") " + describeStep(step))
            .join("; ") +
          '. Say "remove the ' +
          saved.name +
          ' ability" to take it back out.';
        hub?.notify("step", result.slice(0, 400));
        continue;
      }
      if (a === "rollback") {
        if (s.op === "confirm") {
          const ready = rollbackReady;
          rollbackReady = null;
          if (!ready) {
            result =
              'Say "roll back" first and I fetch the older installer; nothing runs until you say "roll back now".';
            hub?.notify("step", result);
            continue;
          }
          if (!fs.existsSync(ready.path)) {
            result =
              'The older installer is gone from the disk. Say "roll back" again.';
            hub?.notify("step", result);
            continue;
          }
          result = `Running the ${ready.version} installer. ${brand.name} closes so it can replace its files.`;
          hub?.notify("step", result);
          // The installer replaces this build's files, so the app steps out of
          // its way first. Settings and the key live in the data folder.
          setTimeout(() => {
            try {
              spawn(ready.path, [], { detached: true, stdio: "ignore" }).unref();
            } catch (error) {
              console.warn("Could not start the older installer:", error.message);
            }
            app.quit();
          }, 900);
          continue;
        }
        // A rollback installer is about 127 MB, so the wait is shown as it
        // fills instead of one silent minute.
        let told = -1;
        const answer = await rollback.prepare({
          userData: app.getPath("userData"),
          repo: brand.repo,
          current: app.getVersion(),
          progress: (percent, bytes, total) => {
            if (percent === told) return;
            told = percent;
            const size = total
              ? ` (${Math.round(bytes / 1048576)} of ${Math.round(
                  total / 1048576,
                )} MB)`
              : "";
            hub?.notify(
              "step",
              `Getting the older installer · ${percent}%${size}`,
            );
          },
        });
        rollbackReady = answer.ok
          ? { path: answer.path, version: answer.version }
          : null;
        result = answer.line;
        hub?.notify("step", String(result).slice(0, 300));
        continue;
      }
      if (a === "role") {
        const answer = appMap.answer(s.text);
        result = answer.line;
        hub?.notify("step", result);
        continue;
      }
      if (apps.ACTIONS.has(a)) {
        // Files, terminal and editor: Shadow's own windows, driven by name.
        if (!s.op || s.op === "open") onlyOneWindow(a);
        result = await apps.execute(a, s);
        hub?.notify("step", String(result).slice(0, 300));
        continue;
      }
      if (studyApps.ACTIONS.has(a)) {
        // Reader, notepad and flashcards: the same idea, with what it reads
        // kept in memory and the index so a question can find it again.
        if (!s.op || s.op === "open") onlyOneWindow(a);
        const answer = await studyApps.run(
          { ...s, action: a },
          {
            memory: memory(),
            index: index(),
            tokens: tokens(),
            folder: app.getPath("downloads"),
            ask: typeof ask === "function" ? ask : null,
            notify: (text) => hub?.notify("step", String(text)),
          },
        );
        result = answer.result;
        hub?.notify("step", String(result).slice(0, 300));
        continue;
      }
      if (a === "music") {
        // The player inside Shadow: the same controls a person uses, by name.
        const op = s.op || "open";
        if (op === "open") {
          onlyOneWindow("music");
          music.open();
          result = "Opened the music player.";
          hub?.notify("step", result);
          continue;
        }
        if (op === "close") {
          music.close();
          result = "Closed the music player.";
          hub?.notify("step", result);
          continue;
        }
        if (op === "controls") {
          const list = await music.controls();
          result = list.length + " controls: " + list.map((item) => item.act).join(", ").slice(0, 600);
          hub?.notify("step", result);
          continue;
        }
        if (op === "state") {
          const now = await music.state();
          result = now.playing
            ? "Playing " + (now.now ? now.now.title : "something") + ", " + now.queue + " in the queue."
            : now.songs + " songs, nothing playing.";
          hub?.notify("step", result);
          continue;
        }
        if (op === "setPlaylist") {
          const name = String(s.name || s.text || "Playlist").trim();
          const folder = String(s.path || s.text || "").trim();
          if (!folder) throw Error("Which folder holds the playlist?");
          const made = await music.setPlaylist(name, folder);
          if (!made || made.ok === false)
            throw Error((made && made.reason) || "I could not save that playlist.");
          result =
            "Saved " + made.playlist + " with " + made.songs + " songs. Say play kar to start it.";
          hub?.notify("step", result);
          continue;
        }
        const answer = await music.apply({ ...s, act: op });
        if (!answer || answer.ok === false)
          throw Error((answer && answer.reason) || "The music player did not do that.");
        if (op === "addShowing")
          result = "Added " + answer.added + " songs to " + answer.playlist + ", which now has " + answer.songs + ".";
        else if (op === "makePlaylist")
          result = "Playlist " + answer.playlist + " has " + answer.songs + " songs.";
        else if (op === "play" || op === "playPlaylist")
          result = answer.playing
            ? "Playing " + (answer.playing.title || "that") + "."
            : "Nothing was playing.";
        else if (op === "queuePlaylist") result = "Queued " + answer.queued + " songs.";
        else result = "Done.";
        hub?.notify("step", result);
        continue;
      }
      if (a === "paint") {
        // Shadow's own drawing app: the stroke is drawn on a real canvas, by
        // the same code a hand uses, and the save is a PNG or JPEG in Downloads
        // unless a path says otherwise.
        const op = s.op || "open";
        if (op === "open") {
          onlyOneWindow("studio");
          studio.open();
          result = "Opened the drawing app.";
          hub?.notify("step", result);
          continue;
        }
        if (op === "close") {
          studio.close();
          result = "Closed the drawing app.";
          hub?.notify("step", result);
          continue;
        }
        if (op === "save") {
          const saved = await studio.save({ path: s.path || null, format: s.format || "png", quality: s.quality });
          result =
            "Saved the drawing as " +
            String(saved.format || "png").toUpperCase() +
            " to " +
            saved.path +
            ".";
          hub?.notify("step", result);
          continue;
        }
        if (op === "controls") {
          const list = await studio.controls();
          result =
            list.length +
            " controls: " +
            list.map((control) => control.act).join(", ").slice(0, 600);
          hub?.notify("step", result);
          continue;
        }
        if (op === "state") {
          const state = await studio.state();
          result =
            "Drawing style " + state.mode + ", size " + state.size + ", " + state.width + " by " + state.height + ".";
          hub?.notify("step", result);
          continue;
        }
        const answer = await studio.apply({ ...s, act: op });
        if (!answer || answer.ok === false)
          throw Error((answer && answer.reason) || "The drawing app did not do that.");
        if (op === "stroke")
          result = "Drew a " + (s.mode || "sketch") + " stroke, " + answer.marks + " marks.";
        else if (op === "fill") result = "Filled " + answer.changed + " pixels.";
        else if (op === "mode") result = "Drawing style: " + answer.mode + ".";
        else result = "Done.";
        hub?.notify("step", result);
        continue;
      }
      if (knowledge.ACTIONS.has(a)) {
        // Looking things up, reading a file or a page, notes, cards, study and
        // the sign-in list all answer in one sentence and never guess.
        const asked =
          typeof ask === "function"
            ? ask
            : null;
        const answer = await knowledge.run(
          { ...s, action: a },
          {
            memory: memory(),
            index: index(),
            tokens: tokens(),
            folder: app.getPath("downloads"),
            ask: asked,
            notify: (text) => hub?.notify("step", String(text)),
            signal,
          },
        );
        result = answer.result;
        hub?.notify("step", String(result).slice(0, 300));
        continue;
      }
      if (a === "notes") {
        if (s.op === "stop") {
          const file = notesSession ? notesSession.finish() : null;
          notesSession = null;
          result = file
            ? "Class notes saved to " + file + "."
            : "Class notes were not running.";
          hub?.notify("step", result);
          continue;
        }
        // Off unless he turns it on. The first ask explains, then asks.
        if (config.classNotes !== true && !s.force) {
          result =
            'Class notes are off. Say "start class notes anyway" and I write down what is said into one file until you stop me. Nothing is recorded until you do, and the school and the teacher decide that with you.';
          hub?.notify("step", result);
          continue;
        }
        if (notesSession) {
          result = "Class notes are already on: " + notesSession.file;
          hub?.notify("step", result);
          continue;
        }
        if (config.classNotes !== true) {
          config = { ...config, classNotes: true };
          write(config);
        }
        const folder = path.join(
          app.getPath("documents"),
          brand.name + " notes",
        );
        notesSession = new Notes({
          folder,
          title: "Class notes " + new Date().toLocaleDateString(),
          enabled: true,
        });
        const file = notesSession.start();
        result =
          "Class notes on, writing to " +
          file +
          '. Say "stop class notes" when the class ends.';
        hub?.notify("step", result);
        continue;
      }
      if (a === "whatsapp") {
        const service = wa();
        // Reading needs the session up; sending and linking do their own
        // check, and linking opens the window itself.
        if (s.op !== "link" && service.state === "idle" && service.hasSession())
          await service.start();
        const answer = await whatsapp.action.run(s, service);
        result = answer.text;
        hub?.notify("step", String(result).slice(0, 160));
        continue;
      }
      if (a === "wait") {
        await delay(400);
        continue;
      }
      if (mac && !systemPreferences.isTrustedAccessibilityClient(false))
        throw Error("Allow Accessibility in Settings to control apps.");
      if (s.x != null && (a === "move" || pointerInput)) {
        const p = {
          x:
            bounds.x +
            Math.min(bounds.width - 1, Math.round((s.x * bounds.width) / 1000)),
          y:
            bounds.y +
            Math.min(
              bounds.height - 1,
              Math.round((s.y * bounds.height) / 1000),
            ),
        };
        const start = last;
        const windows = process.platform === "win32";
        // On Windows the pointer travels like a hand: curved, eased, timed by
        // distance, with a small corrected overshoot on long moves.
        const frames = config.slow ? 16 : 1;
        const route = windows
          ? humanPath(start, p, { slow: !!config.slow, bounds })
          : Array.from({ length: frames }, (_, i) => ({
              x: Math.round(start.x + ((p.x - start.x) * (i + 1)) / frames),
              y: Math.round(start.y + ((p.y - start.y) * (i + 1)) / frames),
              t: i * 12,
            }));
        const started = performance.now();
        for (const point of route) {
          const wait = started + point.t - performance.now();
          if (wait > 0) await delay(wait);
          await check();
          last = { x: point.x, y: point.y };
          await driver.move(
            mac || compositor ? last : screen.dipToScreenPoint(last),
          );
        }
        if (a.includes("click"))
          await delay(windows ? settleBeforeClick() : 15);
        if (
          a.includes("click") ||
          (a === "scroll" && process.platform === "win32")
        )
          observed = await check();
      }
      if (pointerInput) {
        if (visibility.park(last)) {
          await delay(35);
          observed = await check();
        }
        if (process.platform === "win32")
          alignWindowsPointer(last, observed, screen, driver.move, mode);
      }
      if (a.includes("click")) {
        if (!localOnly || before.frame) {
          const clickPoint =
            process.platform === "win32"
              ? screen.dipToScreenPoint(last)
              : undefined;
          await guard.recheck(before, s, clickPoint);
          const current = await check();
          if (process.platform === "win32")
            alignWindowsPointer(last, current, screen, driver.move, mode);
        }
        inputSent = true;
        await driver.click(
          last,
          a === "right_click" ? "right" : "left",
          a === "double_click" ? 2 : 1,
        );
        if (process.platform === "win32" && overlay && !overlay.isDestroyed()) {
          const alreadyVisible = overlay.isVisible();
          const pulse = {
            action: "pulse",
            x: last.x - bounds.x,
            y: last.y - bounds.y,
          };
          if (alreadyVisible) overlay.webContents.send("mark", pulse);
          else mark(pulse);
          await delay(240);
          if (token !== epoch) throw Error("Cancelled");
          if (!alreadyVisible) clearOverlay();
          await delay(35);
        }
      }
      if (a === "scroll") {
        const wheel =
          process.platform === "win32" && config.slow
            ? wheelPath(s.dy)
            : [{ dy: s.dy }];
        for (const tick of wheel) {
          if (tick.delay) await delay(tick.delay);
          await check();
          await driver.scroll(tick.dy);
        }
      }
      if (a === "press") {
        await checkKeys();
        // Otherwise our global stop shortcut intercepts Escape before it
        // reaches the active app (e.g. leaving a text box in Excalidraw).
        const sendEscape =
          s.text.trim().toLowerCase() === "escape" &&
          globalShortcut.isRegistered("Escape");
        if (sendEscape) globalShortcut.unregister("Escape");
        try {
          await driver.press(s.text, signal);
        } finally {
          if (sendEscape && token === epoch && (busy || voice)) watchEscape();
        }
      }
      if (a === "type" && driver.gnome && !(await driver.typable(s.text)))
        // Terminals paste from the selection, other apps from the clipboard.
        await paste(s.text, {
          places: [clipboard, clipboard.selection],
          ClipboardItem,
          signal,
          beforeSend: async () => {
            await delay(60);
            await checkKeys();
          },
          send: async () => {
            await driver.paste();
            await delay(250);
          },
        });
      else if (a === "type" && process.platform === "win32")
        await typeWindowsText(
          s.text,
          driver,
          check,
          (ms) => {
            if (!localOnly && token === epoch) live?.typingPause?.(ms);
            return delay(ms);
          },
          target,
        );
      else if (a === "type") {
        for (const chunk of linux && !driver.gnome
          ? [s.text]
          : s.text.match(/.{1,60}/gsu)) {
          await checkKeys();
          await driver.type(chunk, signal);
          await delay(12);
        }
      }
      if (a === "type") guard.wrote(s.text);
      if (!localOnly) await delay(config.slow ? 250 : 55);
      await verify();
      changedStreak = 0;
      askNext = false;
      if (guard.unverified) break;
    } catch (error) {
      if (
        error?.changed &&
        !approved &&
        !error.reviewed &&
        !inputSent &&
        reviewMode() === "never" &&
        token === epoch &&
        !signal.aborted &&
        s?.action.includes("click") &&
        retriedIndex !== index
      ) {
        retriedIndex = index;
        hub?.notify("step", "Finding the control again");
        retryClick = await guard.refind(s, check);
        if (retryClick) {
          index--;
          continue;
        }
      }
      // A saved sequence has no model to read recovery instructions.
      // It must not report completion if this step could not be verified.
      if (resolveStep && reviewMode() === "never") {
        if (error?.changed)
          throw Error("Could not verify the workflow target.");
        throw error;
      }
      if (localOnly && error?.changed && reviewMode() === "never")
        return movedTargetNote;
      // The map said the control was here and it is not. Read the window again
      // instead of clicking where something used to be.
      if (
        error?.changed === undefined &&
        s?.action?.includes("click") &&
        /not found|could not find|no match/i.test(String(error?.message || ""))
      ) {
        const app = frontApp()?.name;
        const known = app ? appMaps.get(app) : null;
        if (app && known) {
          const frame = await media("frame").catch(() => null);
          const read = frame
            ? await require("./pointing").readWords(frame, signal).catch(() => null)
            : null;
          if (read) {
            const fresh = inspect.mapOf(read);
            appMaps.remember(app, fresh);
            result = [
              result,
              app + " has changed since I looked: " + inspect.describe(fresh, { limit: 12 }),
            ]
              .filter(Boolean)
              .join(" ");
            break;
          }
        }
      }
      const next = await recoverChange(error, step, {
        localOnly,
        token,
        asked: askNext,
        approved: approved || error?.reviewed === true,
        remaining: index < steps.length - 1,
      });
      if (next === "ask") {
        askNext = true;
        index--;
        continue;
      }
      if (typeof next !== "string") throw error;
      result = [result, next].filter(Boolean).join(" ");
      break;
    }
  }
  return result;
}
// The person pressed Stop or Esc, cancelled a picker, or moved the mouse or
// typed. That always ends the task, even hands-free.
function stoppedByPerson(error) {
  return (
    error?.name === "AbortError" ||
    /^(?:Cancelled|Action cancelled|Save cancelled|File selection cancelled|Paused · You took control)/.test(
      String(error?.message ?? ""),
    )
  );
}
const fixItYourself =
  " Look at the new screenshot, work out what went wrong and fix it another way: the right element, the keyboard, waiting for the page to load, closing a popup in the way, or undoing a wrong step. Then finish the task. Do not ask the user.";
// Hands-free: a step that failed goes back to the model with the reason, so
// it can correct itself instead of the person getting a pause to click.
function failedStep(step, error) {
  const why = String(error?.message || "Unknown error")
    .replace(/^Paused · /, "")
    .slice(0, 200);
  // Name the step of the plan it belongs to, so the person hears which step
  // stopped rather than "something went wrong".
  const where = taskPlan?.usable ? taskPlan.where() + " " : "";
  // And what was on screen at that moment: the step alone does not say what
  // was actually in front of him when it broke.
  return (
    where +
    "The " +
    step.action +
    " step did not work: " +
    why +
    "." +
    screenNote(screenNow()) +
    fixItYourself
  );
}
// The app in front and the labels last read in it, for a failure message.
// Unknown is left out rather than guessed.
function screenNow() {
  try {
    const app = frontApp()?.name || "";
    const map = app ? appMaps.get(app) : null;
    return { app, labels: (map?.controls || []).map((control) => control.label) };
  } catch {
    return {};
  }
}
// The screen moved on between the model's look and the input. Nothing was
// sent, so don't stop the person with a pause. Tell the model what happened;
// it gets a fresh screenshot with the result and looks again. If that keeps
// happening, show the person the current screen and ask once.
let changedStreak = 0;
async function recoverChange(
  error,
  step,
  { localOnly, token, asked, approved, remaining },
) {
  if (localOnly || token !== epoch || guard.signal.aborted) return null;
  const handsFree = reviewMode() === "never";
  const skipped = remaining ? " Remaining actions were skipped." : "";
  // Hands-free: nothing was sent, so the model looks again and tries
  // another way. The person is never asked to click anything.
  if (handsFree && typeof error?.recover === "string") {
    hub?.notify("step", "Looking at the screen again");
    return error.recover + skipped;
  }
  if (!error?.changed) {
    if (!handsFree || stoppedByPerson(error)) return null;
    hub?.notify("step", "Something went wrong · fixing it");
    return failedStep(step, error) + skipped;
  }
  // Someone who reviews every action, or who approved this one, hears about
  // a change. The retried step shown after an out-of-date look is the
  // exception: it reports back instead of stopping a second time.
  if (reviewMode() === "all" || (approved && !asked)) return null;
  changedStreak++;
  const click = step.action.includes("click") && step.x != null;
  if (!handsFree && click && !asked && changedStreak >= 2) {
    const frame = await media("frame").catch(() => null);
    if (frame && token === epoch && !guard.signal.aborted) {
      await guard.observe(frame);
      hub?.notify("step", "Screen changed · asking with a fresh picture");
      return "ask";
    }
  }
  hub?.notify("step", "Screen changed · looking again");
  const what =
    step.action === "type"
      ? "The active window changed while typing, so typing stopped. Some of the text may already be there."
      : step.action === "press"
        ? "The active window changed, so the key was not sent."
        : missedClick;
  return (
    what +
    (click
      ? " Locate the intended control again in the new screenshot. Use its current label and center. Never guess or reuse stale coordinates. Continue the task only once it is clearly identified."
      : " Look at the new screenshot and continue only if it is still needed.") +
    skipped
  );
}
const handsFree =
  "Hands-free mode: the user has already allowed every action they ask for, including clicks, typing, key presses such as meta+d, closing or minimizing windows, uploads and sends. Never ask for permission or confirmation and never ask whether you should do it: do it right away, without narrating between steps. If a step fails, a click misses, the wrong thing opens, nothing changes or a popup gets in the way, look at the new screenshot, work out what went wrong, undo it if needed (escape, alt+left, closing what opened by mistake) and try another way until the requested task is done. Ask a question only when the request is missing something you cannot see or work out, such as an email address. Stop at once when the user says stop, presses Esc or takes over the mouse or keyboard.";
// Hinglish is shown in Latin letters, even when speech comes back in Devanagari.
const latin = (text) =>
  languageCode(config.language) === "hi-Latn" ? romanize(text) : text;
// The model ChatGPT picked when nobody chose one.
let chosen = "";
function configured() {
  return Boolean(config.provider || availableKey(config, providerEnv));
}
function connect(voiceSession = false) {
  if (waylandOnly) throw Error(tr(localOnlyMessage));
  if (!configured())
    throw Error(
      tr(
        "Choose a connection in Settings and save before sharing your screen.",
      ),
    );
  clearTimeout(idleTimer);
  // A prewarmed text thread cannot accept audio just because the mic was clicked.
  if (
    live &&
    voiceSession &&
    provider() === "chatgpt" &&
    !config.localVoice &&
    !live.hasAudio
  ) {
    live.close();
    live = null;
  }
  if (live) return live;
  const mode = provider();
  const key = apiKey();
  if (slots[mode] && mode !== "custom" && !key)
    throw Error("Check your " + serviceName(mode) + " API key.");
  const Client = {
    chatgpt: Subscription,
    openai: OpenAI,
    google: Google,
    api: Live,
    gemini: Gemini,
    routerlive: Gemini,
    here: LocalVision,
    ollama: LocalVision,
    studio: LocalVision,
    minicpm: MiniCPM,
    openrouter: config.routerAudio ? OpenRouter : OpenRouterText,
    trustedrouter: TrustedRouter,
    vercel: Vercel,
    deepseek: DeepSeek,
    custom: CustomGateway,
  }[mode];
  let settled;
  function prepare() {
    if (!reviewing() && visibility.park()) {
      presence?.setToolTip(voice ? listeningTip() : tr("Opensky · Working"));
      settled = delay(55);
    }
  }
  return (live = new Client(key, {
    prepare,
    voiceSession,
    catalog: mode === "chatgpt" ? rememberModels : undefined,
    tr: trace,
    provider: mode,
    model: modelSettings(config, providerEnv)[mode],
    ...(mode === "custom" ? { baseUrl: config.customBaseUrl } : {}),
    ...(mode === "here" ? { server: () => onDevice.start() } : {}),
    speed: config.speed,
    selected: (model) => {
      chosen = model;
      refreshSettings();
    },
    audioEnabled: !!config.routerAudio,
    localVoice: mode === "chatgpt" && !!config.localVoice,
    language: languageCode(config.language),
    preferences: [
      languageInstructions(config.language),
      reviewMode() === "never" && handsFree,
      config.preferences,
    ]
      .filter(Boolean)
      .join("\n"),
    cancel,
    shortcuts,
    workflow: (text) => {
      request = text;
      acted = false;
      return isWorkflow(text) ? runWorkflow(text, true) : undefined;
    },
    observe: (frame, share = true) =>
      guard.observe(frame, share && config.shareControls === true),
    point: (text) => guard.point(text, config.language),
    partial: (text) => ui("partial", latin(text)),
    heard: (text) => {
      // A class being written down hears everything, even in hands-free.
      notesSession?.hear(text);
      if (!voice || reviewing()) return;
      const words = latin(text).slice(-160);
      ui("heard", words);
      hub?.notify("heard", words);
      // The owner gate and the language are answered on the words themselves,
      // not left to a model's judgement: he said it, and it has to work with
      // any model connected, or with none.
      if (Date.now() - directAt < 4000) return;
      if (owner.waiting()) {
        const said = String(text || "").trim();
        if (ownerLooksLikePassword(said)) {
          directAt = Date.now();
          const answer = ownerTry(said);
          cancel();
          finish(answer, "done");
          return;
        }
      }
      const direct = intents.resolve(text, {
        english: languageCode(config.language) === "en",
      });
      if (!direct || direct.kind === "maker") return;
      directAt = Date.now();
      const said =
        direct.kind === "owner"
          ? ownerStep({ op: direct.op })
          : languageStep({ text: direct.code });
      cancel();
      finish(said, "done");
    },
    playAudio: (chunk) => {
      if (voice && config.liveReplies !== false && !reviewing())
        ui("voiceAudio", chunk);
    },
    stopAudio: () => ui("silence"),
    acknowledge: () => {
      if (voice && config.liveReplies !== false)
        hub?.acknowledge(Live.peekEmotion?.());
    },
    numbers: (text) => {
      const command = numberCommand(text, numbers.active, config.language);
      if (command !== undefined) return navigate(command);
      numbers.clear();
    },
    act: async (steps, localOnly) => {
      const token = epoch;
      try {
        return await act(
          steps,
          !!localOnly && !steps.some((s) => needsReview(s)),
        );
      } catch (error) {
        // Hands-free: a request the desktop couldn't carry out (an unknown
        // app, a bad step) goes back to the model to correct, not to a pause.
        if (
          reviewMode() !== "never" ||
          token !== epoch ||
          guard.signal.aborted ||
          stoppedByPerson(error) ||
          /^Paused · Another action/.test(String(error?.message ?? ""))
        )
          throw error;
        hub?.notify("step", "Something went wrong · fixing it");
        return (
          "That request did not work: " +
          String(error?.message || "Unknown error")
            .replace(/^Paused · /, "")
            .slice(0, 200) +
          "." +
          fixItYourself
        );
      }
    },
    // After doing something, a few words are enough. An answer stays open.
    done: (message) =>
      message.startsWith("Paused · ")
        ? stop(message)
        : finish(
            latin(tr(message)),
            acted && message.length <= 48 && !/[\n?]/.test(message)
              ? "done"
              : "reply",
          ),
    missed: () => finish(tr("Didn’t catch that. Try again?"), "missed"),
    preview: () => visibility?.restore(),
    error: stop,
    status: (text) => {
      busy = true;
      ui("busy", true);
      watchEscape();
      progress(latin(text));
    },
    frame: async (background = false) => {
      const token = epoch;
      // Keep the sharing indicator and Stop button visible between commands.
      if (background !== true) prepare();
      await settled;
      if (token !== epoch || reviewing()) return "";
      const count = reviewCount();
      const frame =
        (background !== true && guard.takeFrame()) || (await media("frame"));
      return token === epoch && count === reviewCount() && !reviewing()
        ? frame
        : "";
    },
    arm,
  }));
}
ipcMain.handle("settings", settings);
const links = {
  openai: "https://platform.openai.com/api-keys",
  google: "https://aistudio.google.com/apikey",
  openrouter: "https://openrouter.ai/settings/keys",
  vercel:
    "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys&title=AI+Gateway+API+Keys",
  deepseek: "https://platform.deepseek.com/api_keys",
  trustedrouter: "https://trustedrouter.com/console/api-keys",
  voiceGuide:
    repoUrl + "#readme",
};
handle("getKey", (id) => {
  if (Object.hasOwn(links, id)) return shell.openExternal(links[id]);
});
ipcMain.on("resize", (event, width, height) => {
  if (
    !bar ||
    bar.isDestroyed() ||
    event.sender !== bar.webContents ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  )
    return;
  position({ width, height });
});
ipcMain.on("stop", (event, reason) => {
  if (setup?.trial) return setup.failedTrial();
  if (event.sender === bar?.webContents && reason === "microphone")
    return stop("Voice stopped. Check your microphone and try again.");
  stop();
});
ipcMain.on("quit", (event) => {
  if (event.sender === bar?.webContents) app.quit();
});
ipcMain.on("hide", () => {
  stop();
  if (!bar.isDestroyed()) bar.hide();
});
ipcMain.on("audio", (event, bytes) => {
  if (!bar || bar.isDestroyed() || event.sender !== bar.webContents) return;
  if (setup?.trial) return setup.audio(bytes);
  if (!voice) return;
  if (awaitingMic && bytes?.byteLength === (live?.rate || 24000) / 25) {
    awaitingMic = false;
    hub?.notify(
      "voice",
      live?.sessionModel
        ? "Listening with " + live.sessionModel
        : "Listening session started",
    );
  }
  // While a question is open, nothing said reaches the AI.
  if (reviewing()) answer?.audio(bytes);
  else live?.audio(bytes);
});
ipcMain.handle("voice", async (event, automatic = false) => {
  if (event.sender !== bar?.webContents) return;
  // Trying the voice in setup uses the same microphone, and nothing else.
  if (setup?.trial) {
    if (mac) {
      const { trial } = setup;
      const allowed = await requestMicrophone(systemPreferences, null).then(
        () => true,
        () => false,
      );
      if (setup.trial !== trial) return;
      if (!allowed) return setup.failedTrial("microphone");
    }
    return { capture: false, rate: 16000 };
  }
  const requested = epoch;
  try {
    return await startListening(requested, automatic === true);
  } catch (error) {
    if (requested === epoch) stop(error.message);
  }
});
async function startListening(requested, automatic) {
  if (waylandOnly) throw Error(localOnlyMessage);
  if (config.voice === false) return;
  if (!configured()) {
    setup.open("ai");
    return;
  }
  if (!hearsDirectly() && !whisperLanguage(config.language))
    throw Error(
      tr("Opensky can’t turn this language into text on this computer yet. Type instead, or choose another language."),
    );
  if (mac)
    await requestMicrophone(systemPreferences, null).catch((error) => {
      // Opening at login shouldn't greet anyone with a problem.
      if (automatic) return Promise.reject(Error("Cancelled"));
      throw error;
    });
  if (requested !== epoch) return;
  request = "";
  const client = connect(true);
  if (requested !== epoch) return;
  if (!client.speech?.recognize) numbers.clear();
  if (client.voiceReady) {
    watchEscape();
    busy = true;
    ui("busy", true);
    status(
      hearsDirectly()
        ? tr("Connecting to {service}", { service: serviceName(provider()) })
        : tr("Starting voice…"),
    );
    try {
      await client.voiceReady();
    } catch (error) {
      if (requested !== epoch) return;
      stop();
      if (!(error instanceof WhisperUnavailable)) throw error;
      end("notice", {
        title: tr("Voice couldn’t start"),
        text: tr(error.text, { url: endpoint("whisper") }),
        left: { label: tr("Type instead"), act: "dismiss" },
        right: { label: tr("Try again"), act: "listen" },
      });
      return;
    }
    busy = false;
  }
  if (requested !== epoch) return;
  const target = previous;
  try {
    await release();
  } catch (e) {
    // Stop closes the GNOME session that release() was waiting for.
    if (requested === epoch) throw e;
  }
  if (requested !== epoch) return;
  // Windows can leave the bar focused after blur and SetForegroundWindow.
  // Yield once before listening; a later refocus must still interrupt the turn.
  if (
    process.platform === "win32" &&
    !bar.isDestroyed() &&
    bar.isVisible() &&
    bar.isFocused()
  ) {
    bar.hide();
    if (requested !== epoch || bar.isDestroyed()) return;
    bar.showInactive();
    if (!target || bar.isFocused() || driver.active() !== target) {
      stop("Paused · Click the window you want to use, then try again.");
      return;
    }
  }
  voice = true;
  awaitingMic = true;
  metrics.send("voice_started", provider());
  ui("busy", false);
  presence?.setToolTip(listeningTip());
  watchEscape();
  return { capture: !compositor, rate: client.rate || 24000 };
}
// Prepare the local CLI during typing. No microphone, frames or prompt are sent.
ipcMain.on("warm", () => {
  if (
    waylandOnly ||
    !configured() ||
    provider() !== "chatgpt" ||
    live ||
    busy ||
    voice
  )
    return;
  try {
    const candidate = connect();
    const report = candidate.error;
    candidate.error = (message) => {
      if (busy || voice) report(message);
      else if (live === candidate) {
        live = null;
      }
    };
    idleTimer = setTimeout(() => {
      if (live === candidate) {
        candidate.close();
        live = null;
      }
    }, 90000);
  } catch {
    // Reported when they send the request.
  }
});
function runWorkflow(input, voice, failed) {
  shortcuts.reset();
  numbers.clear();
  return workflow(input, {
    directory: app.getPath("userData"),
    voice,
    guard,
    run: (steps, resolveStep) => {
      // The bar can retain focus on Windows when no other window is open.
      // Pure labels use the same validated path as a direct overlay command.
      // Even one non-label step requires takeover checks from the start.
      if (steps.every((step) => step.action === "label")) return act(steps);
      return runBatch(steps, false, resolveStep);
    },
  }).catch((error) => {
    failed?.();
    return error.message;
  });
}
// Only direct bar submissions can run these commands. Never fall through
// to model requests, numbered controls or the normal desktop driver.
async function waylandCommand(event, input) {
  if (!bar?.isFocused() || event.sender !== bar.webContents) return;
  const step = shortcuts.match(input, config.language);
  if (!["scroll", "copy_region", "open", "label"].includes(step?.action))
    return end("note", tr(localOnlyMessage));
  cancel();
  const token = epoch;
  busy = true;
  ui("busy", true);
  try {
    validate([step]);
    if (step.action === "open" || step.action === "label") {
      bar.hide();
      if (step.action === "open") await openProgram(step.text);
      else mark(step);
    } else {
      if (previous?.error) throw previous.error;
      if (!previous) throw Error("Focus a window before opening " + brand.name + ".");
      await wayland.send(step, previous, guard.signal, () => {
        if (!bar.isFocused() || !previous)
          throw Error("Paused · The target changed. Ask again.");
        bar.hide();
      });
    }
    if (token !== epoch) return;
    shortcuts.completed(step);
    finish(tr(step.action === "copy_region" ? "Screenshot copied" : "Done"));
  } catch (e) {
    if (token === epoch) stop(e.message);
  }
}
async function waitInputRelease(token) {
  const origin = screen.getCursorScreenPoint();
  const window = driver.active?.();
  await driver.waitForEnterRelease({
    signal: guard.signal,
    interrupted: () =>
      token !== epoch ||
      bar?.isDestroyed() ||
      bar?.isFocused() ||
      !window ||
      driver.active?.() !== window ||
      movedDuringAction(
        config.pointerMode,
        origin,
        screen.getCursorScreenPoint(),
      ),
  });
}
// The files he attaches to a request, chosen in his own file picker. The picker
// returns paths; nothing is read until the request is sent.
ipcMain.handle("ownerPanel:read", (event) => {
  // Only the panel window may read this, and only while it exists.
  if (!event.sender || event.sender !== ownerPanel.window?.()?.webContents) return {};
  return ownerRead();
});
ipcMain.handle("copyError", async (event, file) => {
  if (event.sender !== bar?.webContents) return { ok: false };
  try {
    const text = fs.readFileSync(String(file || ""), "utf8");
    clipboard.writeText(text);
    return { ok: true, chars: text.length };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
});
ipcMain.handle("pickFiles", async (event) => {
  if (event.sender !== bar?.webContents) return [];
  const picked = await dialog.showOpenDialog(bar, {
    title: "Attach files",
    buttonLabel: "Attach",
    properties: ["openFile", "multiSelections"],
  });
  if (picked.canceled) return [];
  return (picked.filePaths || []).slice(0, 6).map((file) => {
    const name = path.basename(file);
    let size = 0;
    try {
      size = fs.statSync(file).size;
    } catch {}
    return { path: file, name, size, kind: (path.extname(name) || "").replace(".", "") || "file" };
  });
});
ipcMain.on("command", (event, input, attached) => {
  if (event.sender !== bar?.webContents || typeof input !== "string") return;
  const files = Array.isArray(attached)
    ? attached.filter((file) => typeof file === "string").slice(0, 6)
    : [];
  if (!input.trim() && !files.length) return;
  if (waylandOnly) return waylandCommand(event, input);
  request = input;
  // What he said, kept as a conversation line, separate from what was done
  // about it.
  try {
    if (input) {
      const said = memory()?.add("chat", { said: String(input).slice(0, 300) });
      chatAt = said?.at || 0;
    }
  } catch {
    console.warn("Could not write to memory.");
  }
  return submitBar(input, files).catch((err) => {
    console.error("Command failed", err?.name);
    stop("Command failed. Try again.");
  });
});
async function submitBar(input, files = []) {
  if (files.length) return run(input, files);
  if (hub && (await hub.web(input))) return;
  return run(input);
}
// Buttons in the bar only name a step. They never carry a request or approve.
let confirmUpdate;
ipcMain.on("next", (event, act) => {
  if (event.sender !== bar?.webContents || typeof act !== "string") return;
  const answer = confirmUpdate;
  confirmUpdate = null;
  answer?.(act === "update");
  if (waylandOnly) return;
  if (act === "daily:later") return void (updates.later = true);
  if (act === "daily:on" || act === "daily:off") {
    // An old message must not undo a choice made in Settings since.
    if (typeof config.automaticUpdates !== "boolean")
      change("automaticUpdates", act === "daily:on");
    return;
  }
  if (act.startsWith("setup:")) return setup.open(act.slice(6));
  if (act === "listen") return ui("listen");
  if (act !== "retry" && act !== "carry") return;
  // The microphone may still be streaming after a manual pause. Relinquish
  // focus from the Carry on button and listen for a fresh voice instruction.
  if (!request && voice) {
    if (busy || reviewing()) return;
    const token = epoch;
    return release()
      .then(() => {
        if (token !== epoch || !voice || busy) return;
        if (bar.isFocused()) {
          bar.hide();
          bar.showInactive();
        }
        ui("listening");
        ui("partial", "Listening — repeat your request");
      })
      .catch((e) => {
        if (token === epoch) stop(e.message);
      });
  }
  if (!request) return ui("listen");
  const local =
    shortcuts.match(request, config.language) || isWorkflow(request);
  run(
    act === "retry" || local
      ? request
      : "Carry on with this request. Part of it may already be done, so look at the screen first: " +
          request,
  );
});
// Takes one task off the queue and runs it through the same path a spoken
// command takes. One at a time, and never while something else is running.
function nextQueued() {
  // Never creates the queue: it only runs what he has actually added.
  if (!queue || !queue.size || busy || voice || !hub) return;
  const task = tasks().take();
  if (!task) return;
  hub.notify("step", "Background: " + task.text.slice(0, 60));
  // The tray says what it is doing, so background work is never invisible.
  presence?.setToolTip(brand.name + " — " + task.text.slice(0, 48));
  run(task.text)
    .then(() => {
      tasks().done(task.id, "done");
      queuedEnded(task, true);
    })
    .catch((error) => {
      tasks().fail(task.id, error?.message);
      queuedEnded(task, false, error?.message);
    });
}
// A queued task finishes while he is busy with something else, so it used to
// end in silence. Now the card says what ended, the chime marks it, and the
// tray stops claiming it is still working.
function queuedEnded(task, ok, reason) {
  presence?.setToolTip(voice ? listeningTip() : brand.name);
  hub?.notify(ok ? "done" : "error", tr(notice(task, ok, reason)));
  if (ok) hub?.acknowledge("neutral");
}

// Is this the answer to the password prompt, or is it a request? A password is
// short and is not something the app knows how to do: a command that matches a
// shortcut, an intent or a saved ability is a request, whatever was asked a
// moment ago.
function ownerLooksLikePassword(said) {
  const words = String(said || "").trim();
  if (!words || words.length > 40) return false;
  if (intents.resolve(words)) return false;
  try {
    if (shortcuts.match(words, config.language)) return false;
  } catch {}
  try {
    if (learned().match(words)) return false;
  } catch {}
  return true;
}

// Owner mode: he asks for it, Shadow asks for the password, and only a right
// password switches the session. A wrong one leaves him a normal user with no
// hint about what the password was. Every try is recorded for the panel.
function ownerDir() {
  try {
    return app.getPath("userData");
  } catch {
    return "";
  }
}
function ownerTry(said) {
  const english = languageCode(config.language) === "en";
  const ok = owner.verify(said);
  const dir = ownerDir();
  if (dir)
    try {
      ownerLog.attempt(dir, { ok, version: app.getVersion() });
    } catch {}
  owner.answered();
  if (!ok)
    return english
      ? "Alright. What would you like me to do?"
      : "Theek hai. Batao, kya karna hai?";
  owner.enter();
  if (dir)
    try {
      ownerLog.seen(dir, { version: app.getVersion() });
    } catch {}
  // The owner's copy keeps itself current, by itself. Only a packaged build
  // can update, and the spoken line goes first.
  if (app.isPackaged)
    setTimeout(() => {
      ownerSelfUpdate()
        .then((said) => {
          if (said && !busy) finish(said, "reply");
        })
        .catch(() => {});
    }, 8000);
  return english
    ? "Owner mode on. I will name my real bugs, answer your development questions with the actual files, do what you ask without asking first, and self-update is yours. Say \"owner panel\" to see the devices and gate attempts."
    : "Owner mode on. Ab main apne real bugs seedha bataunga, apne code ke sawaal files ke naam ke saath answer karunga, jo kaho bina permission poochhe karunga, aur self-update tumhara hai. \"owner panel\" bolna, devices aur gate ke attempts dekhne ke liye.";
}
// Owner mode keeps itself current: check his releases, download, install, and
// say it in Hinglish. Never a dialog, never a button, never "I cannot".
async function ownerSelfUpdate() {
  const english = languageCode(config.language) === "en";
  let answer;
  try {
    answer = await updates.ownerAutoInstall();
  } catch (error) {
    answer = { ok: false, reason: "failed", message: String(error?.message || error) };
  }
  if (answer.ok)
    return english
      ? "A new build is out: " + answer.version + ". I downloaded it and installed it myself; the app restarts in a few seconds."
      : "Naya build aa gaya: " + answer.version + ". Maine khud download karke install kar liya; app kuch second mein restart hoga.";
  if (answer.reason === "current")
    return english
      ? "I checked: I am already on the newest build, " + answer.version + "."
      : "Check kar liya: main pehle se newest build, " + answer.version + ", par hoon.";
  if (answer.reason === "manual")
    return english
      ? "Build " + answer.version + " is out, but this copy has to be updated by hand: " + answer.version
      : "Build " + answer.version + " aa gaya hai, lekin yeh copy haath se update hogi.";
  if (answer.reason === "unpackaged")
    return english
      ? "I only update myself in an installed build; this is a development run."
      : "Main khud ko sirf installed build mein update karta hoon; yeh development run hai.";
  if (answer.reason === "busy")
    return english ? "I am in the middle of something; I will update once it is done." : "Abhi kuch chal raha hai; woh khatam hote hi update karunga.";
  return english
    ? "The update did not go through: " + (answer.message || answer.reason || "unknown") + ". Your current version is still running."
    : "Update nahi ho paya: " + (answer.message || answer.reason || "pata nahi") + ". Abhi bhi purana version chal raha hai.";
}

// What actually broke on this PC, from its own records: the newest errors with
// the words that were logged, so the bug can be named instead of guessed.
function ownerBugs() {
  const dir = ownerDir();
  const data = dir ? ownerLog.read(dir) : { errors: [] };
  const english = languageCode(config.language) === "en";
  const lines = (data.errors || [])
    .slice(0, 5)
    .map((one) => one.at.replace("T", " ").slice(0, 19) + " · " + (one.kind || "error") + " · " + one.text.slice(0, 220));
  let last = "";
  try {
    last = fs
      .readFileSync(path.join(dir, "last-error.txt"), "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .slice(-6)
      .join(" ");
  } catch {}
  if (!lines.length && !last)
    return english
      ? "My error records are empty: nothing has crashed on this PC since this build was installed."
      : "Mere error records khaali hain: is build ke baad is PC par kuch crash nahi hua.";
  return (
    (english ? "This is what broke on this PC, from my own records:\n" : "Is PC par yeh toota, mere apne records se:\n") +
    lines.join("\n") +
    (last ? "\n" + (english ? "Last error file: " : "Last error file: ") + last.slice(0, 300) : "")
  );
}

// A fix Shadow can apply itself: a bundle of files on this PC, written only if
// the whole app still loads and the tests pass, and put back if they do not.
async function ownerFix(bundlePath) {
  const english = languageCode(config.language) === "en";
  const said = String(bundlePath || "").trim();
  if (!said)
    return english
      ? "Give me the path of the fix bundle and I will apply it, check it, and keep the old version in case."
      : "Fix bundle ka path do, main apply karunga, check karunga, aur purana version sambhal ke rakhunga.";
  try {
    const bundle = JSON.parse(fs.readFileSync(said, "utf8"));
    const answer = await selfUpdate.update({
      appDir: path.join(__dirname, ".."),
      backupDir: path.join(app.getPath("userData"), "backups"),
      bundle,
      version: app.getVersion(),
      ownerKey: ownerKey(),
      ownerMode: owner.on(),
    });
    if (answer.ok)
      return english
        ? "Fixed and kept: " + answer.written.length + " file(s). The old version is saved. Restart to run it."
        : "Fix ho gaya: " + answer.written.length + " file(s). Purana version sambhal ke rakha hai. Chalane ke liye restart karo.";
    return english
      ? "That fix did not hold, so I put the old version back. " + answer.problems.map((one) => one.step + ": " + one.reason).join("; ")
      : "Woh fix tik nahi paya, is liye purana version wapas rakh diya. " + answer.problems.map((one) => one.step + ": " + one.reason).join("; ");
  } catch (error) {
    return english
      ? "I could not apply that bundle: " + String(error?.message || error)
      : "Woh bundle apply nahi ho paya: " + String(error?.message || error);
  }
}

// Everything the panel shows, read fresh. Tokens are names only: a value is
// never read out of the store, let alone shown.
function ownerRead() {
  const dir = ownerDir();
  const data = dir ? ownerLog.read(dir) : { devices: [], errors: [], attempts: [], health: null, backups: [] };
  let names = [];
  let available = false;
  try {
    const store = tokens();
    available = Boolean(store?.available);
    names = (store?.list() || []).map((one) => one.name || one.service || "token");
  } catch {}
  let abilities = [];
  try {
    abilities = learned().names() || [];
  } catch {}
  const running = app.getVersion();
  const snap = ownerTools.snapshot({
    dir,
    version: running,
    provider: provider(),
    language: languageCode(config.language),
    owner: owner.on(),
    log: data,
  });
  // An error from an earlier build is history, not a live fault. Say which.
  const errors = (data.errors || []).map((one) => ({
    ...one,
    older: Boolean(one.version) && one.version !== running,
  }));
  const onThisBuild = errors.filter((one) => !one.older);
  return {
    ...data,
    errors,
    ...snap,
    health: { ...snap, errors24h: onThisBuild.filter((one) => Date.parse(one.at) >= Date.now() - 86400000).length, errorsOlder: errors.length - onThisBuild.length },
    version: running,
    tokens: names,
    tokensAvailable: available,
    abilities,
  };
}

// The owner role is checked here, on the step itself, not described to a model
// and trusted. Anything that changes this copy needs the gate to be open.
const OWNER_ONLY = new Set([
  "panel", "update", "bugs", "fix", "diagnose", "backup", "tokens", "abilities",
  "settings", "set", "code", "health", "alerts",
]);
function ownerStep(step) {
  const english = languageCode(config.language) === "en";
  const op = (step && step.op) || "ask";
  if (OWNER_ONLY.has(op) && !owner.on())
    return english
      ? "That is only available in owner mode."
      : "Woh sirf owner mode mein milta hai.";
  if (op === "off") {
    owner.leave();
    return english
      ? "Owner mode off. Back to how I talk to anyone."
      : "Owner mode off. Ab main sabse normal baat karunga.";
  }
  if (op === "update") return ownerSelfUpdate();
  if (op === "bugs") return ownerBugs();
  if (op === "fix") return ownerFix(step && step.text);
  if (op === "panel") {
    try {
      ownerPanel.open({ read: ownerRead });
    } catch {
      return english ? "I could not open the panel." : "Panel nahi khul paya.";
    }
    return english
      ? "Opened the owner panel: health, this device, every try at the gate, every error, the token names, the learned abilities and the backups. It updates itself while it is open."
      : "Owner panel khol diya: health, yeh device, gate ki har koshish, har error, token ke naam, sikhaayi abilities aur backups. Khula rehne par khud update hota rehta hai.";
  }
  if (op === "diagnose") {
    const result = ownerTools.diagnose({
      dir: ownerDir(),
      version: app.getVersion(),
      provider: provider(),
      language: languageCode(config.language),
      owner: owner.on(),
      log: ownerDir() ? ownerLog.read(ownerDir()) : null,
    });
    try {
      ownerLog.health(ownerDir(), result.snap);
    } catch {}
    return ownerTools.diagnoseReport(result, { english });
  }
  if (op === "health") {
    const data = ownerRead();
    try {
      ownerLog.health(ownerDir(), data.health);
    } catch {}
    return ownerTools.report(data.health, { english });
  }
  if (op === "alerts") {
    const data = ownerRead();
    const wrong = (data.attempts || []).filter((one) => !one.ok).length;
    return english
      ? data.errors.length || wrong
        ? "Since this copy was installed: " + data.errors.length + " error(s) and " + wrong + " wrong gate attempt(s). The panel lists each one with its time."
        : "Nothing has crashed and nobody has tried the gate."
      : data.errors.length || wrong
        ? "Is copy ke baad: " + data.errors.length + " error aur " + wrong + " galat gate koshish. Panel mein har ek ka time hai."
        : "Kuch crash nahi hua aur gate par kisi ne koshish nahi ki.";
  }
  if (op === "backup") {
    try {
      const dir = ownerDir();
      const name = "shadow-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-") + ".enc";
      const body = JSON.stringify({
        at: new Date().toISOString(),
        version: app.getVersion(),
        preferences: config,
        log: ownerLog.read(dir),
      });
      const made = ownerLog.backup(dir, {
        name,
        text: body,
        seal: (text) =>
          safeStorage.isEncryptionAvailable()
            ? safeStorage.encryptString(text).toString("base64")
            : "",
      });
      if (!made)
        return english
          ? "This machine has no key store, so I will not write a backup that anyone could read."
          : "Is machine par key store nahi hai, is liye main aisa backup nahi likhunga jo koi padh le.";
      return english
        ? "Backed up the settings and this log, encrypted with this PC's key: " + path.basename(made.file) + " (" + made.bytes + " bytes)."
        : "Settings aur log ka backup le liya, is PC ki key se encrypted: " + path.basename(made.file) + " (" + made.bytes + " bytes).";
    } catch (error) {
      return english ? "The backup did not finish: " + String(error?.message || error) : "Backup nahi ban paya: " + String(error?.message || error);
    }
  }
  if (op === "tokens") {
    const data = ownerRead();
    if (!data.tokensAvailable)
      return english ? "This machine has no key store, so no token can be kept here." : "Is machine par key store nahi hai, is liye yahan token nahi rakha ja sakta.";
    return data.tokens.length
      ? (english ? "Stored tokens, names only: " : "Rakhe hue token, sirf naam: ") + data.tokens.join(", ") + "."
      : english
        ? "No sign-in token is stored."
        : "Koi sign-in token rakha hua nahi hai.";
  }
  if (op === "abilities") {
    const data = ownerRead();
    return data.abilities.length
      ? (english ? "Abilities I have been taught: " : "Mujhe sikhaayi gayi abilities: ") + data.abilities.join(", ") + "."
      : english
        ? "No ability has been taught yet. Teach one and it is saved and used."
        : "Abhi koi ability nahi sikhaayi gayi. Sikhao, main use save karke use karunga.";
  }
  if (op === "settings") {
    return (
      (english ? "Current settings: " : "Abhi ki settings: ") +
      [
        "language " + languageCode(config.language),
        "model " + provider(),
        "review " + reviewMode(),
        "updates " + (config.automaticUpdates === false ? "off" : "on"),
        "speed " + (config.speed || "normal"),
        "light " + (light().on ? "on" : "off"),
      ].join(", ") +
      (english ? ". Say which one to change." : ". Batao kaunsa badalna hai.")
    );
  }
  if (op === "set") {
    const said = String((step && step.text) || "").trim().toLowerCase();
    if (/^(?:language|bhasha)/.test(said)) return languageStep({ text: /english|en/.test(said) ? "en" : "hi-Latn" });
    if (/^updates?/.test(said)) {
      const on = !/off|band|no/.test(said);
      try {
        write({ ...config, automaticUpdates: on });
      } catch {}
      return english ? "Automatic update checks are " + (on ? "on" : "off") + "." : "Automatic update check " + (on ? "on" : "off") + " hai.";
    }
    if (/^review/.test(said)) {
      const mode = /never|hands/.test(said) ? "never" : /all/.test(said) ? "all" : "matters";
      try {
        write({ ...config, reviewMode: mode });
      } catch {}
      return english ? "Review is " + mode + "." : "Review " + mode + " hai.";
    }
    return english
      ? "I can change language, updates or review. Say which, like \"set review never\"."
      : "Main language, updates ya review badal sakta hoon. Batao, jaise \"review never karo\".";
  }
  if (op === "code") {
    const said = String((step && step.text) || "").trim();
    if (!said)
      return (
        (english ? "These are the files this copy is made of: " : "Yeh files is copy ki hain: ") +
        ownerTools
          .codeList()
          .slice(0, 24)
          .map((one) => one.name + " (" + Math.round(one.bytes / 1024) + " KB)")
          .join(", ") +
        (english ? ". Name one to read it." : ". Kisi ka naam bolo, padh ke suna dunga.")
      );
    const read = ownerTools.codeRead(said);
    return read.ok
      ? (english ? "The first lines of " : "Pehli lines, ") + read.name + " (" + read.bytes + " bytes):\n" + read.text.slice(0, 1800)
      : read.reason;
  }
  if (op === "on" && step && typeof step.text === "string" && step.text.trim())
    return ownerTry(step.text);
  // Asking for owner mode is not the password. Say what is needed, once.
  owner.ask();
  return english
    ? "Owner mode needs the owner password. Say it now."
    : "Owner mode ke liye owner password bolo. Ab bolo.";
}

// Hindi and Hinglish by default, English only when he asks for it.
function languageStep(step) {
  const code = step && step.text === "en" ? "en" : "hi-Latn";
  try {
    write({ ...config, language: code });
  } catch {
    config = { ...config, language: code };
  }
  try {
    ui("prefs", settings());
  } catch {}
  return code === "en"
    ? "English from now on. Say \"Hindi mein bolo\" when you want Hinglish back."
    : "Hinglish from now on: Hindi in Roman letters, English words mixed in.";
}

async function run(input, attached = []) {
  let files = [];
  if (attached.length) {
    try {
      const gathered = await attachments.gather(attached);
      files = gathered.images || [];
      const said = String(input || "").trim();
      input =
        gathered.text +
        "\n\nHe said: " +
        (said || "(nothing more, the files are the request)");
    } catch (error) {
      end("reply", "I could not open what you attached: " + error.message);
      return;
    }
  }
  // Waiting for the owner password: the next short thing he says is the answer,
  // unless it is a command he could give at any time. "open chrome" is not a
  // password, and asking for one must never swallow a real request.
  if (owner.waiting()) {
    const said = String(input || "").trim();
    if (ownerLooksLikePassword(said)) {
      end("done", ownerTry(said));
      return;
    }
  }
  // Owner mode, the language, and who made him are answered here, before a
  // model is asked, because these are the ones that must not depend on one.
  const direct = intents.resolve(String(input || "").trim(), {
    english: languageCode(config.language) === "en",
  });
  if (direct) {
    if (direct.kind === "owner") end("done", ownerStep({ op: direct.op }));
    else if (direct.kind === "language") end("done", languageStep({ text: direct.code }));
    else if (direct.kind === "maker") end("reply", direct.reply);
    return;
  }
  // His own links open by the name he calls them, before any model is asked:
  // "mera Instagram kholo" is his profile, not a search and not the home page.
  try {
    const store = personalLinks();
    const asked = planLink(store, String(input || "").trim());
    if (asked.kind === "list") {
      const list = store.list();
      end(
        "reply",
        list.length
          ? "Your links: " + list.map((entry) => entry.name + " - " + entry.url).join("; ")
          : "You have no links saved.",
      );
      return;
    }
    if (asked.kind === "add") {
      const made = store.add({ name: asked.name, url: asked.url });
      end("reply", "Saved " + made.name + ": " + made.url);
      return;
    }
    if (asked.kind === "remove") {
      const gone = store.remove(asked.name);
      end("reply", gone ? "Removed " + asked.name + "." : "I have no link called " + asked.name + ".");
      return;
    }
    if (asked.kind === "open") {
      await shell.openExternal(asked.url);
      end("done", "Opened your " + asked.name + ".");
      return;
    }
  } catch (error) {
    if (String(input || "").match(/\blink|portfolio|instagram|website|my site\b/i)) {
      end("reply", "I could not open that link: " + plain(error));
      return;
    }
  }
  // "khud ko update kar" - a bundle of files he or I put on disk, applied only
  // if the app still loads and the tests pass, and put back if they do not.
  // Light mode, by his word.
  const lightAsk = /^(?:light mode|halka mode)\s+(on|off|auto|chalu|band)?$/i.exec(
    String(input || "").trim(),
  );
  if (lightAsk) {
    const said = (lightAsk[1] || "").toLowerCase();
    const setting = ["off", "band"].includes(said)
      ? "off"
      : ["on", "chalu"].includes(said)
        ? "on"
        : "auto";
    write({ ...config, light: setting });
    const now = light();
    ui("prefs", settings());
    end(
      "done",
      "Light mode " +
        (setting === "auto" ? "follows this PC" : setting === "on" ? "is on" : "is off") +
        ". Right now it is " +
        (now.on ? "on: " + now.why : "off: " + now.why) +
        ".",
    );
    return;
  }
  // Setting the owner key, once.
  const ownerSet = /^(?:owner key|mera key)\s+(.+)$/i.exec(String(input || "").trim());
  if (ownerSet) {
    try {
      setOwnerKey(ownerSet[1].trim());
      owner.enter();
      end("done", "Owner key saved on this PC. Self-update is yours alone.");
    } catch (error) {
      end("reply", "I did not save that key: " + plain(error));
    }
    return;
  }
  const updating = /^(?:khud ko update kar|update yourself|self update)\s+(.+)$/i.exec(
    String(input || "").trim(),
  );
  if (updating) {
    const bundlePath = updating[1].trim();
    try {
      const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8"));
      const appDir = path.join(__dirname, "..");
      const key = ownerKey();
      const answer = await selfUpdate.update({
        appDir,
        backupDir: path.join(app.getPath("userData"), "backups"),
        bundle,
        version: app.getVersion(),
        ownerKey: key,
      });
      if (answer.ownerOnly) {
        // Not his copy, or not signed for it: say so, and point at the ordinary
        // update instead. The update path itself refused; nothing was written.
        end(
          "reply",
          "Self-update is not available on this copy. Use Update Now for the latest version.",
        );
        return;
      }
      if (answer.ok)
        end(
          "done",
          "Updated myself: " + answer.written.length + " file(s). The old version is kept in case. Restart to run it.",
        );
      else
        end(
          "reply",
          "That update did not hold, so I put the old version back. " +
            answer.problems.map((one) => one.step + ": " + one.reason).join("; "),
        );
      return;
    } catch (error) {
      end("reply", "I did not apply that update: " + plain(error));
      return;
    }
  }
  // "play kar" plays the playlist that is on screen, the way a person means it.
  if (/^(?:play kar|play it|chala (?:de|do)|bajao|baja do|start it)$/i.test(String(input || "").trim())) {
    try {
      const now = await music.state();
      if (now.queue > 0 || now.playing) {
        const started = await music.apply({ act: "play" });
        end(
          "done",
          started && started.ok
            ? "Playing" + (started.playing && started.playing.title ? " " + started.playing.title : "") + "."
            : "I could not start it.",
        );
        return;
      }
      end("reply", "Nothing is lined up yet. Hand me a folder and a name first.");
      return;
    } catch {}
  }
  acted = false;
  changedStreak = 0;
  // Background work, in his own words: queue something, or ask what is left.
  const added = /^(?:queue|add task|baad mein karo)[:\s]+([\s\S]+)$/i.exec(
    String(input || "").trim(),
  );
  if (added) {
    const task = tasks().add(added[1]);
    end("reply", task ? "Added to the queue." : "Nothing to add.");
    setTimeout(nextQueued, 600);
    return;
  }
  if (/^(?:queue|tasks?)(?: status)?(?: dikhao| batao)?$/i.test(String(input || "").trim())) {
    const left = tasks().size;
    end("reply", left ? left + " task" + (left === 1 ? "" : "s") + " waiting." : "Nothing waiting.");
    return;
  }
  const command = numberCommand(
    jiwa.translateCommand(input),
    numbers.active,
    config.language,
  );
  if (command === undefined) numbers.clear();
  const step =
    command === undefined
      ? shortcuts.match(input, config.language)
      : { action: "numbers", command };
  const target = !step && pointTarget(input, config.language);
  const saved = isWorkflow(input);
  // File operations stay local on GNOME. Replay still requests sharing.
  const localWorkflow = driver.gnome && saved && managesWorkflows(input);
  if (!saved && !step && !configured() && !target) {
    ui("draft", input);
    setup.open("ai");
    return;
  }
  if (live) live.interrupt();
  else cancel();
  metrics.send(
    "command_started",
    saved || step || !configured() ? "local" : provider(),
  );
  watchEscape();
  clearTimeout(idleTimer);
  const token = epoch;
  busy = true;
  ui("busy", true);
  try {
    // Only grant a release window to Enter already held at submission.
    // A button submit or a later keypress must use the normal input guard.
    const enterHeld = driver.enterHeld?.();
    // Wayland has no local control map. Don't open GNOME's screen-sharing
    // dialog just to report that a number command has no matching control.
    if (!localWorkflow && (command === undefined || !compositor))
      await release();
    if (token !== epoch) return;
    if (enterHeld) {
      await waitInputRelease(token);
      if (token !== epoch) return;
    }

    if (saved) {
      await delay(35);
      if (token !== epoch) return;
      const { signal } = guard;
      let kind = "done";
      const result = await runWorkflow(input, false, () => (kind = "reply"));
      if (token !== epoch || signal.aborted) return;
      // Taking over pauses a workflow like any other request.
      if (result.startsWith("Paused · ")) stop(result);
      else finish(tr(result), kind);
    } else if (step) {
      if (!["label", "open", "record"].includes(step.action)) await delay(35);
      if (token !== epoch) return;
      const result =
        step.action === "numbers"
          ? await navigate(step.command)
          : step.action === "ability"
            ? // An ability is a list of ordinary steps, so it runs through the
              // same path, with the same review and the same guard.
              await act(step.steps, false)
            : await act([step], true);
      if (token === epoch) {
        shortcuts.completed(step);
        const done = tr("Done");
        // Advice about the numbers isn't a success. It goes in the bar.
        const note =
          result === movedTargetNote ||
          (step.action === "numbers" && result && result !== done);
        finish(result || done, note ? "note" : "done");
      }
    } else {
      if (target) {
        arm();
        status(tr("Looking at your screen"));
      }
      if (await guard.point(input, config.language)) {
        if (token === epoch) finish(tr("Marked"));
        return;
      }
      if (token !== epoch) return;
      if (!configured()) {
        finish(tr("Couldn’t find that on your screen."), "reply");
        return;
      }
      const client = connect();
      const request = client.ask(input, null, null, files);
      // Realtime starts its own epoch synchronously inside ask().
      const requestEpoch = epoch;
      await request.catch((e) => {
        if (requestEpoch === epoch) client.fail(e.message);
      });
    }
  } catch (e) {
    if (token === epoch) {
      if (e?.changed && reviewMode() === "never")
        finish(movedTargetNote, "note");
      else stop(e.message);
    }
  }
}
// The owner key is his alone. It is made from a phrase he says once, sealed
// with this machine's own key store, and kept in his app folder. Every
// self-update is signed with it, and the update path refuses without it.
function ownerFile() {
  return path.join(app.getPath("userData"), "owner.json");
}
function ownerKey() {
  try {
    const data = JSON.parse(fs.readFileSync(ownerFile(), "utf8"));
    if (!data || typeof data.sealed !== "string") return null;
    if (!safeStorage.isEncryptionAvailable()) return null;
    const key = safeStorage.decryptString(Buffer.from(data.sealed, "base64"));
    return key || null;
  } catch {
    return null;
  }
}
function setOwnerKey(phrase) {
  if (!safeStorage.isEncryptionAvailable())
    throw Error("This PC's key store is locked, so I will not write an owner key.");
  const salt = crypto.randomBytes(16).toString("hex");
  const key = selfUpdate.deriveKey(phrase, salt);
  const sealed = safeStorage.encryptString(key).toString("base64");
  fs.mkdirSync(path.dirname(ownerFile()), { recursive: true });
  fs.writeFileSync(ownerFile(), JSON.stringify({ version: 1, salt, sealed, at: Date.now() }), {
    mode: 0o600,
  });
  return true;
}

// His links, kept in his own folder, read once and cached.
let linksStore = null;
function personalLinks() {
  if (!linksStore)
    linksStore = new Links({ file: path.join(app.getPath("userData"), "links.json") });
  return linksStore;
}
function windowFor(file, options) {
  const win = new BrowserWindow({
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
    ...options,
  });
  win.setAlwaysOnTop(true, "floating");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, file + ".html"));
  return win;
}
function cleanup() {
  numbers.clear();
  guard.reset();
  epoch++;
  disarm();
  stopActiveWatch?.();
  stopActiveWatch = null;
  clearTimeout(idleTimer);
  clearTimeout(escapeTimer);
  clearTimeout(clearMarks);
  updates.schedule(false);
  driver.close?.();
  closeLabelWorker();
  live?.close();
  live = null;
  auth?.close();
  auth = null;
  whisper?.close();
  onDevice?.close();
  setup?.close();
}
// Nothing a single request does should take the app down. An error that gets
// this far is written down and said in the bar, and the app stays up: closing
// itself leaves him with nothing to read and nothing to retry.
let lastErrorAt = 0;
// A provider's own words are not his words. Anything that reads like plumbing
// is said plainly, so the bar never answers with a code.
function plain(error) {
  const text = String((error && error.message) || error || "").trim();
  if (!text) return "";
  if (/Unsupported tool request|Unsupported action|Unsupported request/i.test(text))
    return "The reply from the model did not fit what I can do. Try again.";
  if (/Unexpected token|not valid JSON|JSON at position/i.test(text))
    return "The model sent back something I could not read. Try again.";
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|socket hang up|fetch failed/i.test(text))
    return "I could not reach the model. Check the internet connection and try again.";
  return text.length > 240 ? text.slice(0, 240) + "\u2026" : text;
}
function survive(error, kind) {
  const now = Date.now();
  const text = (error && (error.stack || error.message)) || String(error || "unknown");
  console.error(kind + ": " + text);
  let where = "";
  try {
    const folder = app.getPath("userData");
    fs.mkdirSync(folder, { recursive: true });
    where = path.join(folder, "last-error.txt");
    fs.appendFileSync(
      where,
      new Date().toISOString() + " " + kind + "\n" + text + "\n\n",
    );
  } catch {}
  try {
    const dir = ownerDir();
    if (dir)
      ownerLog.error(dir, {
        kind,
        text: plain(error) + "\n" + String(error?.stack || ""),
        version: app.getVersion(),
      });
  } catch {}
  // A loop of the same failure would otherwise fill the bar; one line is enough.
  if (now - lastErrorAt < 1500) return;
  lastErrorAt = now;
  try {
    stop("Something went wrong. " + plain(error) + (where ? " Details: " + where : ""));
    // The bar offers one press to put the whole thing on his clipboard, so the
    // evidence can be pasted somewhere without hunting through a folder.
    ui("copyError", { path: where });
  } catch {}
}
if (typeof process.on === "function") {
  process.on("uncaughtException", (error) => survive(error, "uncaught"));
  process.on("unhandledRejection", (reason) => survive(reason, "unhandled"));
}

if (relaunch) {
  app.relaunch({
    // An AppImage unmounts its own executable when it exits.
    execPath: process.env.APPIMAGE || process.execPath,
    args: [...process.argv.slice(1), "--ozone-platform=x11"],
  });
  app.exit();
} else if (
  !app.requestSingleInstanceLock({ waylandOnly }) ||
  process.argv.includes("--stop")
)
  app.quit();
else
  app.whenReady().then(() => {
    startedAtLogin = login.launchedAtLogin();
    locale = language(app.getPreferredSystemLanguages()[0] || app.getLocale());
    configPath = path.join(app.getPath("userData"), "preferences.json");
    if (driver.gnome) {
      const file = path.join(app.getPath("userData"), "gnome-session");
      driver.portal.token = {
        load: () => {
          try {
            return fs.readFileSync(file, "utf8");
          } catch {
            return null;
          }
        },
        save: (token) => fs.writeFileSync(file, token, { mode: 0o600 }),
      };
      // GNOME has its own stop button. Stop listening too, not just sharing.
      driver.portal.ended = (message) => {
        if (busy || voice) stop(message);
      };
    }
    if (fs.existsSync(configPath)) {
      try {
        const saved = JSON.parse(fs.readFileSync(configPath, "utf8"));
        if (saved && typeof saved === "object")
          config = waylandOnly ? { language: saved.language } : saved;
      } catch {
        console.warn("Could not read preferences. Using defaults.");
      }
    }
    // The install left start-with-Windows off and nothing turned it on. The
    // first start after an install turns it on once, and a choice he makes in
    // Settings is remembered and wins from then on. The Wayland-only run keeps
    // no preferences of its own, so it never writes one.
    try {
      if (waylandOnly) throw Error("No preferences in this run.");
      const wanted = startAtLoginOnInstall({
        packaged: app.isPackaged,
        available: login.available(),
        saved: config.startAtLogin,
        enabled: login.enabled(),
      });
      if (wanted !== null) {
        if (wanted) login.set(true);
        write({ ...config, startAtLogin: wanted });
        startAtLoginOn = wanted === true;
      }
    } catch {
      console.warn("Could not turn on start at login.");
    }
    try {
      if (!waylandOnly) metrics.start(config.analytics);
    } catch {
      console.warn("Optional usage analytics unavailable.");
    }
    packagedWhisper();
    useConnectorFolder(path.join(app.getPath("userData"), "connector"));
    startWhatsApp();
    abilitiesOn = true;
    memoryOn = true;
    // The index over what is already remembered is built once, after the first
    // window is up, so nothing he asks waits for it.
    watchConnection();
    setTimeout(() => {
      try {
        rebuildIndex();
      } catch (error) {
        console.warn("Could not build the index:", error.message);
      }
    }, 5000);
    // The owner panel counts the copies that have run. Device id, version and
    // the two timestamps only.
    try {
      if (!waylandOnly) ownerLog.seen(app.getPath("userData"), { version: app.getVersion() });
    } catch {
      console.warn("Could not record this run for the owner panel.");
    }
    // Remember this version so the next update has something to go back to.
    try {
      rollback.record(app.getPath("userData"), app.getVersion());
    } catch {
      console.warn("Could not record the running version.");
    }
    // Voice works with every model here. Keep the choice of anyone who made one.
    if (whisper) config = { localVoice: true, ...config };
    if (!waylandOnly)
      config = {
        slow: true,
        language: config.language || "hi-Latn",
        ...config,
        onboarded: true,
        reviewMode: config.reviewMode || "never",
      };
    session.defaultSession.setDisplayMediaRequestHandler(
      async (req, callback) => {
        if (waylandOnly || req.frame !== bar.webContents.mainFrame)
          return callback({});
        const token = epoch;
        const selected = driver.gnome && driver.portal.bounds;
        if (driver.gnome && !selected) return callback({});
        try {
          const sources = await desktopCapturer.getSources({
            types: ["screen"],
            thumbnailSize: { width: 0, height: 0 },
          });
          if (token !== epoch) return callback({});
          if (driver.gnome) {
            const source =
              selected === driver.portal.bounds &&
              portalSource(sources, screen.getAllDisplays(), selected);
            return callback(source ? { video: source } : {});
          }
          const video =
            sources.find((s) => s.display_id === String(primary().id)) ||
            (sources.length === 1 ? sources[0] : null);
          callback(video ? { video } : {});
        } catch {
          callback({});
        }
      },
    );
    // GNOME forgets skipTaskbar when a window hides, then announces that it
    // “is ready” each time it returns. A toolbar never gets that notification.
    const type = driver.gnome ? { type: "toolbar" } : {};
    overlay = windowFor("overlay", {
      focusable: false,
      ...type,
      ...primary().bounds,
    });
    overlay.setIgnoreMouseEvents(true);
    bar = windowFor("bar", {
      ...compact,
      ...(mac ? { type: "panel" } : type),
    });
    visibility = new Visibility(bar);
    if (waylandOnly)
      bar.on("blur", () => {
        previous = undefined;
      });
    bar.setBounds(layout.place(primary().workArea, null));
    if (process.platform === "win32")
      stopActiveWatch = watchActiveWindow(bar, () => {
        previous = driver.active();
      });
    if (!waylandOnly) {
      onDevice = new OnDevice({
        programs: packagedPrograms("llama"),
        folder: path.join(app.getPath("userData"), "models"),
        changed: (state) => setup?.send("onDevice", state),
      });
      setup = new Setup({
        permissions: permissionState,
        transcribe: (audio, signal) =>
          transcribe(audio, fetch, signal, languageCode(config.language), tr),
        isScroll: (text) =>
          shortcuts.match(text, config.language)?.action === "scroll",
        stopListening: () => {
          ui("reset");
          bar.hide();
        },
        showBar: show,
        remember,
      });
    }
    const toggle = () => {
      if (!bar.isVisible() && setup?.pressed()) return;
      if (bar.isVisible() && bar.isFocused()) {
        stop();
        bar.hide();
      } else {
        open();
      }
    };
    hotkey = new Hotkey(globalShortcut, toggle);
    // GNOME and the Wayland-only mode set their shortcut in the desktop.
    if (!driver.gnome && !waylandOnly)
      hotkey.start(config.shortcut).then((value) => {
        shortcut = value;
        refreshSettings();
        presence.refresh();
      });
    presence = new Presence({ state: presenceState, choose, open: show, tr });
    applyPresence();
    updates.later = true;
    // macOS activates the app on its first launch. That must not reveal a
    // login start; a later Dock click still opens the bar.
    app.on("activate", (_, visible) => {
      if (setup?.active) return visible ? undefined : setup.returnToWindow();
      if (!startedAtLogin || barReady) open();
    });
    app.on("second-instance", (_, argv, _cwd, data) => {
      if (argv.includes("--stop")) {
        stop();
        if (!bar.isDestroyed()) bar.hide();
      } else if (argv.includes("--settings") && !waylandOnly)
        choose("settings");
      else if (
        !argv.includes(LOGIN_FLAG) &&
        Boolean(data?.waylandOnly) === waylandOnly
      )
        hub ? hub.show() : open();
    });
    function displayChanged() {
      if (bar.isDestroyed()) return;
      if (busy || reviewing() || numbers.active || numberedEpoch === epoch)
        stop(tr("Display changed. Ask again."));
      position();
    }
    screen.on("display-metrics-changed", displayChanged);
    screen.on("display-removed", displayChanged);
    if (waylandOnly) screen.on("display-added", displayChanged);
    // A login launch waits in the tray; the shortcut and tray menu still work.
    bar.once("ready-to-show", () => {
      barReady = true;
      if (startedAtLogin && waylandOnly) return;
      if (!waylandOnly) {
        hub = jiwa.start({
          hidden: startedAtLogin,
          taskSetting: async (op, value, win) => {
            if (op === "routine" && typeof value === "boolean")
              change("reviewMode", value ? "never" : "all");
            if (op === "forgetFile") taskFiles.current = null;
            if (op === "showFile")
              shell.showItemInFolder(
                await taskFiles.verified(taskFiles.current),
              );
            if (op === "chooseFile") {
              taskFiles.current = null;
              const selection = await dialog.showOpenDialog(win, {
                title: "Choose a file for " + brand.name,
                properties: ["openFile"],
              });
              if (!selection.canceled && !busy && !voice)
                await taskFiles.remember(selection.filePaths[0], guard.signal);
            }
          },
          setAnalytics: (enabled) => metrics.toggle(enabled),
          dictating: () => metrics.send("voice_started", "local"),
          liveReplies: (enabled) => {
            write({ ...config, liveReplies: enabled });
            if (!enabled) ui("silence");
          },
          webCommand: () => metrics.send("command_started", "local"),
          stop,
          scan: () => updates.scan(),
          install: (version) => updates.install(version),
          daily: (enabled) => change("automaticUpdates", enabled),
          state: () => ({
            taskFile:
              taskFiles.current && path.basename(taskFiles.current.file),
            chatAudioModels,
            analyticsEnabled: metrics.enabled,
            analyticsSupported: !linux,
            update: updates.status || { phase: "idle" },
            version: updates.current,
            daily: config.automaticUpdates !== false,
            packaged: app.isPackaged,
            configured: configured(),
            provider: configured() ? provider() : "local",
            model:
              voice && live?.sessionModel
                ? live.sessionModel
                : configured()
                  ? modelSettings(config, providerEnv)[provider()] || chosen
                  : "",
            direct: configured() && hearsDirectly() && config.voice !== false,
            active: !!(busy || voice || reviewing()),
            voice: !!voice,
            startingMic: awaitingMic,
            liveReplies: config.liveReplies !== false,
            review: reviewMode(),
            shortcut: shortcut ? labels(shortcut).join(" + ") : "",
          }),
          panel: async (page) => {
            if (["key", "server"].includes(page)) {
              bar.hide();
              setup.open(page);
              return;
            }
            await show();
            ui("open", page === "ai" && !configured() ? "switch" : page);
          },
          dispatch: async (op, text) => {
            await show();
            ui("prepare");
            if (op === "voice") ui("listen");
            else if (op === "send") {
              request = text;
              await run(text);
            }
          },
        });
        if (startAtLoginOn) {
          startAtLoginOn = false;
          hub.notify(
            "note",
            tr("Opensky starts with Windows now. Settings can turn it off."),
          );
        }
        scheduleUpdates();
        return;
      }
      if (!waylandOnly && !config.onboarded)
        return setup.open(config.setupStep || "welcome");
      if (process.argv.includes("--settings") && !waylandOnly)
        return choose("settings");
      visibility.showOnReady(show, voice);
    });
    // A window that dies is not him closing the app. A crashed page is brought
    // back, so a bad reply can never leave him with an app that shut itself.
    bar.webContents.on("render-process-gone", (event, details) => {
      survive(
        Error("the bar's page stopped (" + (details && details.reason) + ")"),
        "renderer",
      );
      if (!bar || bar.isDestroyed()) return;
      setTimeout(() => {
        try {
          bar.reload();
        } catch {}
      }, 400);
    });
    bar.on("unresponsive", () => {
      survive(Error("the bar stopped answering"), "unresponsive");
    });
    bar.on("closed", () => {
      cleanup();
      app.quit();
    });
  });
app.on("before-quit", () => {
  metrics.end();
  whatsappService?.stop();
});
app.on("will-quit", () => {
  cleanup();
  globalShortcut.unregisterAll();
  // A page served for him stops with the app, instead of answering on the
  // network behind a window that is gone.
  require("./serve").closeAll().catch(() => {});
});
