const brand = require("./brand-data");
const { quickCommand } = require("./languages");
const { shortcut } = require("./shortcuts");
const { windowsApps } = require("./windows-apps");
const windows = require("./window-control");
const { fileActions, validateFile } = require("./task-files");
const { KINDS } = require("./memory");
const apps = require("./app-map");
const folders = ["desktop", "downloads", "documents", "pictures", "videos"];
const programs = {
  calendar: ["Calendar", "outlookcal:"],
  mail: ["Mail", "mailto:"],
  calculator: ["Calculator", "calc.exe"],
  notes: ["Notes", "notepad.exe"],
  files: ["Finder", "explorer.exe"],
  browser: ["Safari", "https://www.google.com"],
  settings: ["System Settings", "ms-settings:"],
  music: ["Music", "spotify:"],
  camera: ["Photo Booth", "microsoft.windows.camera:"],
  spotify: ["Spotify", "spotify:"],
  chrome: ["Google Chrome", "chrome.exe"],
  slack: ["Slack", "slack:"],
  textedit: ["TextEdit", "notepad.exe"],
  notepad: ["TextEdit", "notepad.exe"],
};
const appNames = [...Object.keys(programs), ...folders];
if (process.platform === "win32") appNames.push(...windowsApps);
// Names models often use for the same programs.
const aliases = {
  safari: "browser",
  "web browser": "browser",
  "default browser": "browser",
  "google chrome": "chrome",
  "microsoft edge": "edge",
  "microsoft word": "word",
  "microsoft excel": "excel",
  "microsoft teams": "teams",
  "visual studio code": "vscode",
  "vs code": "vscode",
  finder: "files",
  "file explorer": "files",
  "system settings": "settings",
  "system preferences": "settings",
  "photo booth": "camera",
  "apple music": "music",
  "ms paint": "paint",
  mspaint: "paint",
  "paint 3d": "paint",
  paint: "paint",
  "print app": "print",
  print: "print",
  "snipping tool": "snipping",
  "screen shot": "snipping",
  screenshot: "snipping",
  "command prompt": "cmd",
  terminal: "powershell",
  "windows terminal": "powershell",
  "windows powershell": "powershell",
  "file manager": "files",
  explorer: "files",
  "google chrome": "chrome",
  chrome: "chrome",
  firefox: "firefox",
  brave: "brave",
  "media player": "media",
  vlc: "vlc",
  "7zip": "sevenzip",
  "7 zip": "sevenzip",
};
// "Chrome", "Google Chrome.app" and "Safari" mean listed programs.
function appName(text) {
  const name = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\.app$/, "");
  return Object.hasOwn(aliases, name) ? aliases[name] : name;
}
// Every desktop driver accepts these chords.
const chordPattern =
  "(?:(?:primary|ctrl|alt|shift|meta)\\s*\\+\\s*){0,4}(?:[a-z0-9,./=[\\]-]|f(?:[1-9]|1[0-2])|space|enter|tab|escape|backspace|delete|home|end|left|right|up|down|pageup|pagedown|insert|printscreen)";
const chordOnly = new RegExp("^" + chordPattern + "$", "i");
// Models and people spell the same keys many ways. Map every alias onto a
// canonical chord the drivers and chordPattern already accept.
const aliasKeys = {
  control: "ctrl",
  ctl: "ctrl",
  cmd: "primary",
  command: "primary",
  win: "meta",
  windows: "meta",
  super: "meta",
  os: "meta",
  gui: "meta",
  option: "alt",
  opt: "alt",
  return: "enter",
  cr: "enter",
  esc: "escape",
  del: "delete",
  bs: "backspace",
  spacebar: "space",
  "space bar": "space",
  arrowup: "up",
  arrow_up: "up",
  "arrow up": "up",
  arrowdown: "down",
  arrow_down: "down",
  "arrow down": "down",
  arrowleft: "left",
  arrow_left: "left",
  "arrow left": "left",
  arrowright: "right",
  arrow_right: "right",
  "arrow right": "right",
  pgup: "pageup",
  page_up: "pageup",
  "page up": "pageup",
  prior: "pageup",
  pgdn: "pagedown",
  page_down: "pagedown",
  "page down": "pagedown",
  next: "pagedown",
  equal: "=",
  equals: "=",
  minus: "-",
  dash: "-",
  hyphen: "-",
  comma: ",",
  period: ".",
  dot: ".",
  slash: "/",
  forwardslash: "/",
  bracketleft: "[",
  leftbracket: "[",
  bracketright: "]",
  rightbracket: "]",
};
// Empty components stay in the result so chordOnly and the drivers reject
// "+delete", "ctrl++a" and "ctrl+enter+" instead of dropping them. A literal
// plus stays unsupported: unshifted "=" types "=" on a US layout.
function normalizeShortcut(value) {
  return value
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s*\+\s*/g, "+")
    .split("+")
    .map((part) => (Object.hasOwn(aliasKeys, part) ? aliasKeys[part] : part))
    .join("+");
}

// Workflows also accept these prefixes but their values are case-sensitive.
function withoutCommandPrefix(input) {
  return input
    .replace(/^(?:hey,?\s+)?open\s*sky,?\s+/i, "")
    .replace(/^(?:please,?\s+)?(?:can|could)\s+you\s+/i, "")
    .replace(/^please,?\s+/i, "");
}
function spoken(input) {
  const text = input
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .trim()
    .replace(/\s+/g, " ");
  return withoutCommandPrefix(text).replace(/,? please$/, "");
}
// Names that must never reach an object lookup.
const reservedNames = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "tostring",
  "valueof",
  "hasownproperty",
]);
const chineseCommands = (language = "auto") =>
  ["auto", "zh", "zh-Hans", "zh-Hant"].includes(language);
const arrows = { 左: "left", 右: "right", 上: "up", 下: "down" };

function local(input, language, platform = process.platform) {
  input = require("./shadow-commands").translateCommand(input, platform);
  const typed = /^type ([\s\S]+)$/i.exec(input.trimStart());
  if (typed && typed[1].trim()) return { action: "type", text: typed[1] };
  const label = /^label ([\s\S]+)$/i.exec(input.trim());
  if (label) return { action: "label", text: label[1], x: 500, y: 400 };
  if (chineseCommands(language)) {
    if (
      /^(?:打开|打開|开启|開啟) *(?:Google +)?Chrome[。！.!]?$/i.test(
        input.trim(),
      )
    )
      return { action: "open", text: "chrome" };
    const arrow = /^按下?向([左右上下])[键鍵][。！.!]?$/.exec(input.trim());
    if (arrow) return { action: "press", text: arrows[arrow[1]] };
  }
  const text = spoken(input);
  // What is on this computer, answered without a model.
  if (
    /^(?:(?:check|show|list) (?:my |the )?drives?|drives? (?:check|dikhao|batao|dekho)(?: (?:karo|kar do))?|(?:kitni|kitna) (?:space|storage) (?:bachi|bacha|left)(?: hai)?|(?:disk|drive) space(?: (?:batao|dikhao|check karo))?|how much (?:space|storage) is (?:left|free)|free space)$/i.test(
      text.trim(),
    )
  )
    return { action: "drives" };
  // "I want to contact the person who made you." One phrase, no question.
  if (
    /(?:tumh?e|tumko|tumhe) (?:banane|banan[e]? wale|banane vale) (?:wale |wala )?se (?:contact|baat|sampark)/.test(
      text,
    ) ||
    /(?:mujhe|main|mai) .{0,40}(?:banane|banane wale) .{0,20}(?:contact|baat) (?:karn[ai]|karna)/.test(
      text,
    ) ||
    /^(?:i )?(?:want to |wanna |need to )?(?:contact|talk to|reach|message) (?:the person who made you|the one who made you|your maker|your developer|your creator)$/.test(
      text,
    )
  )
    return { action: "contact" };
  // Going back one version: fetch first, run only on a clear yes.
  if (
    /^(?:roll ?back|go back) (?:to )?(?:the )?(?:last|previous|older|old) (?:version|build)$/.test(
      text.trim(),
    ) ||
    /^(?:roll ?back|undo the update|revert the update)$/.test(text.trim()) ||
    /^(?:purana|pichla) version (?:wapas|vapas) (?:lao|la do|karo)$/.test(
      text.trim(),
    )
  )
    return { action: "rollback", op: "prepare" };
  if (/^(?:roll ?back|go back) now$/.test(text.trim()))
    return { action: "rollback", op: "confirm" };
  // Class notes: off until he says so. The second form is the yes.
  const notesOn =
    /^(?:start|begin|chalu karo) (?:the )?(?:class |lecture )?notes?(?: anyway| please)?$/.exec(
      text.trim(),
    ) ||
    /^(?:class |lecture )?notes? (?:start|shuru) (?:karo|kar do)$/.exec(
      text.trim(),
    );
  if (notesOn)
    return {
      action: "notes",
      op: "start",
      force: /anyway/.test(text),
    };
  if (
    /^(?:stop|end|finish|close) (?:the )?(?:class |lecture )?notes?$/.test(
      text.trim(),
    ) ||
    /^(?:class |lecture )?notes? (?:stop|band) (?:karo|kar do)$/.test(
      text.trim(),
    )
  )
    return { action: "notes", op: "stop" };
  // "Print app khol", "paint kholo". A Hinglish open phrase names an app even
  // when the app is one this build has never heard of, so it is taken here and
  // the opener decides whether to look it up or search Start. The English
  // "open X" is only taken when X is a name this build knows: a sentence in
  // another language that happens to start with "open" belongs to the model.
  const hinglishOpen =
    /^(?:kholo|khol do|khol)\s+([\s\S]{2,40})$/i.exec(text) ||
    /^([\s\S]{2,40}?)\s+(?:kholo|khol do|khol de|khol|open karo|chalu karo|start karo)$/i.exec(
      text,
    );
  const englishOpen = /^(?:open|launch|start)\s+([\s\S]{2,40})$/i.exec(text);
  const opened =
    hinglishOpen ||
    (englishOpen && appNames.includes(appName(englishOpen[1].trim())) ? englishOpen : null);
  if (opened) {
    const said = opened[1]
      .trim()
      .replace(/^(?:my|the)\s+/i, "")
      .replace(/[\p{P}\p{S}]+$/u, "")
      .replace(/\s+(?:folder|app|window)$/i, "")
      .trim();
    // Not an app name: a prototype key, or a whole sentence with a second
    // verb in it. Those belong to the model, not to a one-line phrase.
    const wrong =
      reservedNames.has(said.toLowerCase()) ||
      said.split(/\s+/).length > 3 ||
      /\b(?:and|then|phir|aur)\b/i.test(said) ||
      /\b(?:mat|nahi|nahin|don'?t|do not|not)\b/i.test(said) ||
      /[\\/&;|<>$`"'(){}\[\]]/.test(said) ||
      /\s\.exe\b/i.test(said);
    if (!wrong && said) return { action: "open", text: appName(said) };
  }
  // "Install Firefox", "Firefox install karo".
  const install =
    /^(?:install|download and install) ([\s\S]{2,60})$/.exec(text.trim()) ||
    /^([\s\S]{2,60}?) (?:ko )?(?:install|instal) (?:karo|kar do|kar de)$/.exec(
      text.trim(),
    );
  if (install) return { action: "install_app", text: install[1].trim() };
  if (
    /^(?:save (?:a |the )?screenshot here|screenshot (?:yahan|yaha|idhar) (?:pe |par )?save (?:karo|kar do|kar de))$/.test(
      text,
    )
  )
    return { action: "save_screenshot", text: "choose" };
  const folder =
    /^(?:save (?:a |the )?screenshot (?:to|in|on) (?:my )?|screenshot (?:leke |le kar |lekar )?)(desktop|downloads|pictures|documents)(?: (?:mein|me|pe|par) save (?:kar do|karo|kar de))?$/.exec(
      text,
    );
  if (folder) return { action: "save_screenshot", text: folder[1] };
  if (
    /^(?:choose a file|select (?:a |this )?file|(?:is |ye |yeh )?file (?:ko )?(?:yahan |yaha )?(?:select|choose) (?:karo|kar lo|kar le|kar do))$/.test(
      text,
    )
  )
    return { action: "select_file" };
  if (
    /^(?:attach (?:the |this )?(?:file|screenshot)|(?:file|screenshot) attach (?:karo|kar do))$/.test(
      text,
    )
  )
    return { action: "attach_file" };
  if (platform !== "linux") {
    const windowStep = windows.windowCommand(text);
    if (windowStep) return windowStep;
  }
  if (
    /^(?:save (?:a |the )?screenshot|take (?:a )?screenshot and save it|screenshot (?:le(?: lo)?(?: aur)? )?save (?:karo|kar do|kar de)|screenshot (?:lo|le lo|le)|स्क्रीनशॉट (?:ले लो|लो|सेव करो))$/u.test(
      text,
    )
  )
    return { action: "save_screenshot" };
  // "Open up Safari", "open the calculator app" and "open my pictures folder".
  const open =
    /^open (?:up )?(?:(?:my|the) )?([a-z ]+?)(?: (app|folder))?$/.exec(text);
  if (open) {
    const name = appName(open[1]);
    const kind = open[2];
    if (
      (kind !== "app" && folders.includes(name)) ||
      (kind !== "folder" &&
        (Object.hasOwn(programs, name) ||
          (platform === "win32" && windowsApps.includes(name))))
    )
      return { action: "open", text: name };
  }
  const step = shortcut(text, platform);
  if (step) return step;
  // Keep punctuation keys (press primary+.) intact and accept key aliases.
  // Normalize and validate each candidate in order: the raw text, then
  // prefixes stripped with the literal period kept, then the spoken form.
  // An invalid candidate falls through, so negations and added actions that
  // merely contain "press ..." stay rejected.
  const key = /^press ([\s\S]+)$/i;
  const spaced = input.trim().replace(/\s+/g, " ");
  for (const candidate of [input.trim(), withoutCommandPrefix(spaced), text]) {
    const chord = key.exec(candidate);
    if (!chord) continue;
    const press = normalizeShortcut(chord[1]);
    if (chordOnly.test(press)) return { action: "press", text: press };
  }
  if (text === "click") return { action: "click" };
  const record = /^record (\d+)(?: seconds?)?$/.exec(text);
  if (record) return { action: "record", seconds: +record[1] };
  return quickCommand(input, language);
}

// Resolve a short follow-up only after a successful local scroll. Never infer
// clicks, target coordinates, or a direction from a model's previous actions.
class LocalCommands {
  constructor(now = () => performance.now()) {
    this.now = now;
  }
  reset() {
    this.previous = null;
  }
  match(input, language = "auto") {
    const previous = this.previous;
    this.reset();
    if (
      previous &&
      this.now() - previous.at < 15000 &&
      (/^(?:a little more|a bit more|scroll a little more)$/.test(
        spoken(input),
      ) ||
        (chineseCommands(language) &&
          /^(?:再滚动一点|再滾動一點|再捲動一點)[。！？.!?]?$/.test(
            input.trim(),
          )))
    )
      return { action: "scroll", dy: previous.direction * 200 };
    // An ability Shadow wrote for itself answers before anything else, but
    // only on its exact words, so it cannot shadow an ordinary command.
    const learned = this.learned?.().match(input);
    if (learned)
      return { action: "ability", name: learned.name, steps: learned.steps };
    return local(input, language);
  }
  completed(step) {
    if (step.action === "scroll" && step.dy)
      this.previous = { at: this.now(), direction: Math.sign(step.dy) };
  }
}
const actions = [
  ...windows.operations,
  ...fileActions,
  "open",
  "drives",
  "install_app",
  "whatsapp",
  "notes",
  "rollback",
  "teach",
  "run",
  "move",
  "click",
  "draw",
  "sketch",
  "plan",
  "recall",
  "video",
  "animate",
  "reel",
  "contact",
  "owner",
  "language",
  "inspect",
  "apk",
  "serve",
  "web",
  "file",
  "pdf",
  "note",
  "cards",
  "study",
  "token",
  "paint",
  "music",
  "role",
  "explorer",
  "terminal",
  "editor",
  "reader",
  "notepad",
  "flashcards",
  "double_click",
  "right_click",
  "scroll",
  "press",
  "type",
  "label",
  "box",
  "line",
  "copy_region",
  "record",
  "wait",
];
const { effects } = require("./controls/cost");
const number = { type: "number", minimum: 0, maximum: 1000 };
const maxSteps = 8;
// An ability is a saved list, not one call: it can be longer than a batch, and
// the two numbers are not the same thing.
const maxAbilitySteps = 20;
// A phrase can carry a slot like {app}; a step fills it in at the moment he
// says the words, so one ability covers every app instead of one per app.
const slotPattern = /\{[\p{L}][\p{L}\p{N} _-]{0,20}\}/u;
// What this build can actually do, in words, with the actions each line
// covers. The list handed to the model is built from this table and from the
// action list itself: a test fails if any action has no line here, so what
// Shadow says it can do cannot drift away from what it can do.
const abilityLines = [
  {
    covers: [],
    phrase:
      "see the screen and read the buttons, links, boxes and labels on it",
  },
  {
    covers: ["click", "double_click", "right_click", "move", "scroll"],
    phrase:
      "click, double-click and right-click a named control, scroll, and move the pointer",
  },
  {
    covers: ["type", "press"],
    phrase:
      "type text and press keyboard shortcuts, including Windows key combinations",
  },
  {
    covers: ["open"],
    phrase: "open an app by name, and use the Start search for others",
  },
  {
    covers: [
      "close_window",
      "minimize_window",
      "maximize_window",
      "restore_window",
      "snap_left",
      "snap_right",
    ],
    phrase:
      "move, close, minimise, maximise, restore and snap windows, and show the desktop",
  },
  {
    covers: ["save_screenshot", "select_file", "attach_file", "gmail_compose"],
    phrase:
      "save a screenshot, choose a file, attach it in the browser, and compose a Gmail message",
  },
  {
    covers: ["label", "box", "line", "copy_region", "record"],
    phrase:
      "highlight things on screen, copy a region to the clipboard, and record a short clip",
  },
  {
    covers: ["draw"],
    phrase:
      "draw on screen along a path of points, which is how it draws in Paint",
  },
  {
    covers: ["inspect"],
    phrase:
      "read an app before touching it: list the controls it can see with their positions, say what it thinks is selected, and keep that map for the session",
  },
  {
    covers: ["contact"],
    phrase:
      "open the Instagram profile and the portfolio of the person who made it, in one window, without asking first",
  },
  {
    covers: ["reel"],
    phrase:
      "make one reel out of a folder of photos: in order, held for a moment each, 9:16, with a line of text or a music bed if it is given",
  },
  {
    covers: ["animate"],
    phrase:
      "animate with ffmpeg: drift over a still, cross-fade a slideshow, slide text in, fade a clip in and out",
  },
  {
    covers: ["apk"],
    phrase:
      "build an Android app on this PC from a folder of web files, install the toolchain if it is missing, and hand over a signed APK",
  },
  {
    covers: ["video"],
    phrase:
      "cut, join, caption, add sound to and reshape video with ffmpeg, and say where the file went",
  },
  {
    covers: ["serve"],
    phrase:
      "serve a folder from this PC on a local address so the page can be opened in a browser, and stop it again",
  },
  {
    covers: ["recall"],
    phrase:
      "look back through what it did before, by task, conversation, drawing, site or video, say what happened, forget one entry, and export all of it to a file",
  },
  {
    covers: ["plan"],
    phrase:
      "write the plan for a task that takes several steps, in the person's own language, and follow it to the end",
  },
  {
    covers: ["sketch"],
    phrase:
      "turn a picture file into a line drawing and draw it on the canvas, edge by edge, instead of guessing points",
  },
  {
    covers: ["run"],
    phrase:
      "run a shell command, which covers writing files, editing code, saving a file and downloading; anything destructive asks the person first",
  },
  {
    covers: ["drives"],
    phrase: "check the drives and how much space is left",
  },
  {
    covers: ["install_app"],
    platform: "win32",
    phrase: "install an app by name on Windows, after checking the exact package",
  },
  {
    covers: ["install_app"],
    platform: "other",
    phrase: "install an app by name on Windows only",
  },
  {
    covers: ["whatsapp"],
    phrase:
      "read and send WhatsApp messages, one chat and one message at a time, after one QR scan with his phone",
  },
  {
    covers: ["notes"],
    phrase:
      "write one file of class notes while it listens, off until he says start",
  },
  {
    covers: ["rollback"],
    phrase:
      "go back one version if an update goes wrong, from the version's own installer",
  },
  {
    covers: ["teach"],
    phrase:
      "write itself a new ability out of the actions it already has, keep it in its own folder, and remove it on request",
  },
  {
    covers: ["wait"],
    phrase: "wait for the screen to settle before the next step",
  },
  {
    covers: ["web"],
    phrase:
      "search the web and read a page's words, and say where the answer came from",
  },
  {
    covers: ["file"],
    phrase:
      "list, find, read, write, copy, move, rename, delete a file or make a folder, by name",
  },
  {
    covers: ["pdf"],
    phrase: "read the words of a PDF, page by page",
  },
  {
    covers: ["note"],
    phrase: "keep a note, find one again, and delete one",
  },
  {
    covers: ["cards"],
    phrase: "make flashcards from a note, a file or a page, and ask them back",
  },
  {
    covers: ["study"],
    phrase:
      "read a syllabus into topics, plan the days before an exam, and ask questions from it",
  },
  {
    covers: ["role"],
    phrase:
      "say which of its own apps does the job of an app he names, and which real program it drives when it has none",
  },
  {
    covers: ["music"],
    phrase:
      "play music from the folders he added, search it, make playlists, and put every song that is showing into a playlist he names",
  },
  {
    covers: ["paint"],
    phrase:
      "draw in its own drawing app, with sketch, paint and watercolour, and save the picture to the Desktop",
  },
  {
    covers: ["explorer", "terminal", "editor"],
    phrase:
      "work with files in its own file explorer, run commands in its own terminal, and open, edit and save a file in its own editor",
  },
  {
    covers: ["reader", "notepad", "flashcards"],
    phrase:
      "read a PDF page by page in its own reader and say plainly when a PDF is only pictures, keep general notes and find them again, and make flashcards from a note or a page and ask them back in a study screen",
  },
  {
    covers: ["owner"],
    phrase:
      "ask for the owner password when he wants owner mode, open it only when the password is right, close it when he says so, show the owner panel of health, devices, gate attempts and errors, run diagnostics, back up its settings and log encrypted, list the token names, list the abilities it was taught, change a setting, read one of its own files, update itself from his releases on its own, and read its own error records to name and apply a fix",
  },
  {
    covers: ["language"],
    phrase:
      "speak Hindi and Hinglish by default, and switch to English, or back, when he asks for it",
  },
  {
    covers: ["token"],
    phrase:
      "keep a sign-in token for a service sealed on this PC, list which are kept, and forget one; adding one happens in Settings",
  },
];
// The one thing it holds back on, always. Not a build limitation: a rule.
const refusals = [
  "change Windows security settings, disable Defender or bypass SmartScreen; the way past a warning is a signed build, not a workaround",
];
function capabilities(platform = process.platform) {
  const windows = platform === "win32";
  const can = abilityLines
    .filter((line) => !line.platform || (line.platform === "win32") === windows)
    .map((line) => line.phrase);
  // Which app does which job, so it uses its own before it drives anyone
  // else's, and knows which ones it does not have.
  can.push("do these jobs in its own apps or the programs on this PC: " + apps.describe());
  const cannot = [
    ...refusals,
    "keep watching the screen or the microphone after a task ends; the background queue runs the tasks he queued, one after another, and nothing more",
  ];
  return { can, cannot };
}
const tool = {
  type: "function",
  name: "desktop",
  description: `Perform 1–${maxSteps} ordered actions per call, including waits. All positions and dimensions use 0 to 1000 on each axis. Inspect the new screen before the next batch.`,
  parameters: {
    type: "object",
    required: ["steps"],
    properties: {
      emotion: {
        type: "string",
        description:
          "Optional feeling for a spoken reply: neutral, warm, happy, excited, calm, serious, sad or playful. Leave it out for a plain reading.",
      },
      steps: {
        type: "array",
        minItems: 1,
        maxItems: maxSteps,
        items: {
          type: "object",
          required: ["action", "effect"],
          properties: {
            action: { type: "string", enum: actions },
            x: number,
            y: number,
            w: {
              type: "number",
              minimum: 0,
              maximum: 1000,
              description:
                "Width for a box or a copied region, and for a line the distance across it goes (a line runs from x, y to x + w, y + h).",
            },
            h: {
              type: "number",
              minimum: 0,
              maximum: 1000,
              description:
                "Height for a box or a copied region, and for a line the distance down it goes.",
            },
            text: {
              type: "string",
              description:
                "For window commands use a named app (" +
                Object.keys(windows.apps).join(", ") +
                "). For save_screenshot omit text or use desktop, documents, downloads, pictures or choose. For select_file give a basename or omit it for a picker. For gmail_compose provide one email address. Omit text for attach_file. Otherwise literal typing, label, shortcut or app name: " +
                appNames.join(", "),
            },
            ability: {
              type: "object",
              description:
                "For teach add: the ability to write for yourself. name is what it is called, phrase is the exact words that start it and may hold a slot like {app} that takes whatever he says in its place, steps is the same list of actions a normal call uses and can use the same {app} to receive that word.",
              properties: {
                name: { type: "string" },
                phrase: { type: "string" },
                steps: {
                  type: "array",
                  maxItems: maxAbilitySteps,
                  items: { type: "object" },
                },
              },
            },
            op: {
              type: "string",
              enum: [
                "status",
                "unread",
                "read",
                "send",
                "link",
                "add",
                "remove",
                "list",
                "set",
                "next",
                "done",
                "up",
                "home",
                "refresh",
                "select",
                "insert",
                "resume",
                "preview",
                "prepare",
                "confirm",
                "cut",
                "join",
                "caption",
                "audio",
                "reel",
                "start",
                "stop",
                "check",
                "build",
                "export",
                "move",
                "slideshow",
                "text",
                "fade",
                "open",
                "close",
                "page",
                "prev",
                "find",
                "reveal",
                "again",
                "got",
                "make",
                "edit",
                "new",
                "delete",
                "controls",
                "press",
                // paint
                "mode",
                "stroke",
                "fill",
                "undo",
                "redo",
                "clear",
                "save",
                "erase",
                "state",
                // music
                "play",
                "pause",
                "toggle",
                "playPlaylist",
                "queuePlaylist",
                "addShowing",
                "makePlaylist",
                "view",
                "shuffle",
                "repeat",
                "volume",
                "setPlaylist",
                "playPlaylist",
                "queuePlaylist",
                "makePlaylist",
                // file
                "write",
                "copy",
                "rename",
                "folder",
                // web
                "search",
                "research",
                // notes, cards, study
                "review",
                "syllabus",
                "plan",
                "quiz",
                // explorer, terminal, editor
                "paste",
                "sort",
                "run",
                "cd",
                "reload",
                "type",
              ],
              description:
                "For whatsapp: status checks the link, unread lists chats with new messages, read opens one chat, send posts a message, link opens the QR window. For paint: mode, stroke, fill, erase, undo, redo, clear, save. For music: play, pause, toggle, playPlaylist, queuePlaylist, addShowing, makePlaylist, view, shuffle, repeat, volume. For file: list, find, read, write, copy, move, rename, delete, folder. For web: search, read, research. For note, cards and study: add, list, find, delete, review, make, syllabus, plan, quiz. For explorer, terminal and editor: browse, paste, sort, run, cd, reload, type. Leave it out for status. For teach: add writes a new ability, preview says what an ability would do without saving it, remove deletes one by name, list says what exists. For recall: find looks through what Shadow remembers, delete removes the entry it finds first, export writes everything to one plain file. For plan: set writes the plan, next marks a step done, done closes it, resume picks up a stopped plan where it stopped instead of starting again.",
            },
            chat: {
              type: "string",
              description:
                "For whatsapp read and send: the chat name as it appears in WhatsApp, e.g. Rahul or Family group.",
            },
            dry: {
              type: "boolean",
              description:
                "For draw and sketch: trace the path without pressing the mouse button, so it can be checked before anything is drawn.",
            },
            note: {
              type: "string",
              description:
                "For reel: one line of text to show over the video. Leave it out for no text.",
            },
            limit: {
              type: "integer",
              description: "For whatsapp read: how many recent messages, 1-50.",
            },
            kind: {
              type: "string",
              enum: KINDS,
              description:
                "For recall delete: only remove an entry of this kind. Leave it out to delete whichever entry matches.",
            },
            file: {
              type: "string",
              description:
                "For sketch: the picture to draw from, as a full path to an image file. Leave it out to use the picture on screen right now. For reel: the music file, if there is one.",
            },
            command: {
              type: "string",
              description:
                "For whatsapp send: the message to post. For run: the exact command line to execute. Windows runs it in PowerShell, macOS and Linux in sh. Anything that deletes, formats, shuts down, publishes or installs asks the person first.",
            },
            path: {
              type: "string",
              description:
                "For draw: the stroke as points on the 0 to 1000 grid, space separated, e.g. 100,200 140,260 200,300. Keep strokes under 200 points.",
            },
            target: {
              type: "string",
              description:
                "For clicks: the visible text or accessible name of the element to click, e.g. Search or Subscribe. Used to land exactly on it.",
            },
            dy: {
              type: "integer",
              description: "Scroll amount. Positive down.",
            },
            seconds: {
              type: "number",
              description: "Recording length, 1–15 seconds",
            },
            points: {
              type: "array",
              maxItems: 4000,
              description:
                "For paint stroke: the line to draw, as points on the drawing canvas (0 to 1400 across, 0 to 900 down). Two points make a line; more make a curve.",
              items: {
                type: "object",
                properties: {
                  x: { type: "number" },
                  y: { type: "number" },
                },
                required: ["x", "y"],
              },
            },
            to: {
              type: "string",
              description:
                "For file copy and file move, and explorer copy and move: the full path it goes to. A folder that already exists takes the file inside it.",
            },
            name: {
              type: "string",
              description:
                "For file rename: the new file name, without a path. For music makePlaylist and addShowing: the playlist name. For note: the note's title. For teach add: the ability's name.",
            },
            body: {
              type: "string",
              description:
                "For file write: the text to put in the file. Leave it out only when appending.",
            },
            count: {
              type: "number",
              description:
                "How many: web search results (1-10), cards to make (1-40), songs or notes to list.",
            },
            days: {
              type: "number",
              description: "For study plan: how many days before the exam, 1-180.",
            },
            mode: {
              type: "string",
              enum: ["sketch", "paint", "watercolour", "off", "all", "one"],
              description:
                "For paint: the drawing style, sketch, paint or watercolour. For music repeat: off, all or one.",
            },
            colour: {
              type: "string",
              description: "For paint and fill: a hex colour such as #1b1b1f.",
            },
            size: {
              type: "number",
              description: "For paint: the brush width in pixels, 1 to 400.",
            },
            opacity: {
              type: "number",
              description: "For paint: how solid the stroke is, 0.05 to 1.",
            },
            page: {
              type: "number",
              description: "For reader page: which page to turn to, counted from 1.",
            },
            volume: {
              type: "number",
              description: "For music volume: 0 to 1.",
            },
            fraction: {
              type: "number",
              description: "For music seek: how far into the song, 0 to 1.",
            },
            query: {
              type: "string",
              description:
                "For file find: what to look for, part of a name or a type such as *.pdf.",
            },
            tags: {
              type: "array",
              maxItems: 8,
              description: "For note add: a few words to find the note by later.",
              items: { type: "string" },
            },
            format: {
              type: "string",
              description:
                "A saved picture's format: png or jpeg. PNG is the default; jpeg makes a smaller file.",
            },
            quality: {
              type: "number",
              description: "For a jpeg picture: quality from 0.4 (smallest) to 1 (best). 0.92 is the default.",
            },
            source: {
              type: "string",
              description:
                "For note add and cards make: where this came from, such as a file name or a page address.",
            },
            effect: {
              type: "string",
              enum: effects,
              description:
                "What this step itself causes. pay: buys, books or orders. delete: removes anything. send: sends, posts, publishes or shares. move: moves or renames files. run: runs a command. agree: accepts terms, installs or grants access. Otherwise none. " + brand.name + " handles any approval itself; never ask the user.",
            },
          },
        },
      },
    },
  },
};
function validate(steps, limit = maxSteps) {
  if (!Array.isArray(steps) || !steps.length || steps.length > limit)
    throw Error(`Expected 1–${limit} actions`);
  for (const s of steps) {
    if (s?.action === "left_click") s.action = "click";
    if (!s || !actions.includes(s.action))
      throw Error(
        "Unsupported action. Use one of: " + actions.slice(0, 40).join(", "),
      );
    const { action: a, x, y, w, h } = s;
    if (fileActions.includes(a)) validateFile(s);
    if (windows.operations.includes(a)) {
      if (
        typeof s.text !== "string" ||
        !Object.hasOwn(windows.apps, appName(s.text))
      )
        throw Error("Unsupported window target");
      s.text = appName(s.text);
    }
    if (
      ["open", "type", "press", "label"].includes(a) &&
      (typeof s.text !== "string" || !s.text || s.text.length > 20000)
    )
      throw Error("Invalid text");
    // An optional hint for local targeting. Drop anything unusable instead
    // of failing the whole call.
    if (s.target !== undefined) {
      const target =
        typeof s.target === "string"
          ? s.target
              .replace(/[\p{Cc}\p{Cf}]/gu, " ")
              .trim()
              .slice(0, 120)
          : "";
      if (target && a.includes("click")) s.target = target;
      else delete s.target;
    }
    if (a === "open" && !slotPattern.test(s.text || "")) {
      // A slot is filled with his words when the ability runs, so there is no
      // name to check yet; everything else has to be a name.
      // A name that is not in the list is not refused any more: the opener
      // tries the known list first, then the Start search, and says plainly
      // when nothing opened. Only something that is not a name at all fails.
      const said = String(s.text || "")
        .replace(/[\p{Cc}\p{Cf}]/gu, " ")
        .replace(/\s+/g, " ")
        .trim();
      // A name is a name. A path, a web address, a scheme handler or a
      // program file is not, and neither is a key that would reach an object
      // prototype: those are how an "open" turns into running something else.
      const looksLikeSomethingElse =
        !said ||
        said.length > 40 ||
        !/[\p{L}\p{N}]/u.test(said) ||
        reservedNames.has(said.toLowerCase()) ||
        /[\\/]/.test(said) ||
        /^[a-z][a-z0-9+.-]*:/i.test(said) ||
        /\.(?:exe|bat|cmd|ps1|msi|com|scr|js|vbs|lnk)$/i.test(said) ||
        said.split(/\s+/).length > 3 ||
        /\b(?:and|then)\b/i.test(said) ||
        !/^[\p{L}\p{N} .&+'#@-]+$/u.test(said);
      if (looksLikeSomethingElse) throw Error("Unsupported app");
      // A Windows app named on another platform is still not openable here.
      if (
        process.platform !== "win32" &&
        windowsApps.includes(appName(said))
      )
        throw Error("Unsupported app");
      const name = appName(said);
      s.text = appNames.includes(name) ? name : said;
    }
    if (a === "press") {
      s.text = normalizeShortcut(s.text);
      if (!chordOnly.test(s.text)) throw Error("Unsupported shortcut");
    }
    if (a === "video") {
      const op = s.op === undefined ? "" : s.op;
      if (!["cut", "join", "caption", "audio", "reel"].includes(op))
        throw Error("Say what to do with the video: cut, join, caption, audio or reel");
      if (typeof s.file !== "string" || !s.file.trim() || s.file.length > 400)
        throw Error("A video step needs the input file");
      s.file = s.file.trim();
      if (typeof s.path !== "string" || !s.path.trim() || s.path.length > 400)
        throw Error("A video step needs the output path");
      s.path = s.path.trim();
      if (s.seconds !== undefined) {
        const n = Number(s.seconds);
        if (!Number.isFinite(n) || n <= 0 || n > 3600)
          throw Error("Give the length in seconds, under an hour");
        s.seconds = n;
      }
      if (op === "join" || op === "caption") {
        if (typeof s.text !== "string" || !s.text.trim())
          throw Error(
            op === "join"
              ? "A join needs the other files, one per line"
              : "A caption needs the lines to show, one per line",
          );
        s.text = s.text.trim();
      }
      if (op === "audio" && (typeof s.text !== "string" || !s.text.trim()))
        throw Error("Adding sound needs the sound file");
    }
    if (a === "web") {
      if (!["search", "read", "open", "research"].includes(s.op || "search"))
        throw Error("Say whether to search, read a page, or research a question");
      if (typeof s.text !== "string" || !s.text.trim() || s.text.length > 400)
        throw Error("Say what to look up, or which page to read");
      s.text = s.text.trim();
      if (s.count !== undefined) {
        const n = Number(s.count);
        if (!Number.isFinite(n) || n < 1 || n > 10) throw Error("Ask for 1 to 10 results");
        s.count = n;
      }
    }
    if (a === "file") {
      const op = s.op || "list";
      if (
        !["list", "find", "read", "write", "copy", "move", "rename", "delete", "folder"].includes(op)
      )
        throw Error(
          "Say what to do with the files: list, find, read, write, copy, move, rename, delete or folder",
        );
      s.op = op;
      for (const field of ["text", "to", "name", "body", "query"])
        if (s[field] !== undefined) {
          if (typeof s[field] !== "string" || s[field].length > 20000)
            throw Error("Invalid " + field + " for a file step");
          s[field] = s[field];
        }
      if (op === "write" && typeof s.body !== "string" && typeof s.value !== "string")
        throw Error("Say what to put in the file");
    }
    if (a === "pdf") {
      if (typeof s.text !== "string" || !s.text.trim() || s.text.length > 400)
        throw Error("Say which PDF to read");
      s.text = s.text.trim();
    }
    if (a === "note" || a === "cards") {
      if (!["add", "list", "find", "delete", "review", "make"].includes(s.op || (a === "note" ? "list" : "make")))
        throw Error("Say what to do: " + (a === "note" ? "add, list, find or delete" : "make or review"));
      if (typeof s.text === "string") s.text = s.text.trim();
      if (s.count !== undefined) {
        const n = Number(s.count);
        if (!Number.isFinite(n) || n < 1 || n > 40) throw Error("Ask for 1 to 40");
        s.count = n;
      }
    }
    if (a === "study") {
      if (!["syllabus", "plan", "quiz"].includes(s.op || "syllabus"))
        throw Error("Say what to do: syllabus, plan or quiz");
      if (typeof s.text !== "string" || !s.text.trim() || s.text.length > 20000)
        throw Error("Give the syllabus, a file, or the topic list");
      s.text = s.text.trim();
      if (s.days !== undefined) {
        const n = Number(s.days);
        if (!Number.isFinite(n) || n < 1 || n > 180) throw Error("Give the days, 1 to 180");
        s.days = n;
      }
    }
    if (a === "token") {
      if (!["list", "remove", "delete"].includes(s.op || "list"))
        throw Error("Tokens are listed or removed here; add one in Settings");
      if (typeof s.text === "string") s.text = s.text.trim();
      // A value never travels through a step.
      delete s.value;
      delete s.body;
    }
    if (a === "paint") {
      const op = s.op || "open";
      if (
        !["open", "mode", "stroke", "fill", "undo", "redo", "clear", "save", "close", "controls", "state", "erase"].includes(
          op,
        )
      )
        throw Error(
          "Say what to do in the drawing app: open, mode, stroke, fill, erase, undo, redo, clear, save, close",
        );
      s.op = op;
      if (op === "mode") {
        if (!["sketch", "paint", "watercolour"].includes(s.text))
          throw Error("A drawing style is sketch, paint or watercolour");
        s.mode = s.text;
        delete s.text;
      }
      // A colour is checked for a stroke and for a fill alike: a fill that was
      // handed a name it could not read used to be painted black without a word.
      if (s.colour !== undefined) {
        if (typeof s.colour !== "string" || !/^#[0-9a-f]{3,8}$/i.test(s.colour))
          throw Error("A colour is a hex value such as #1b1b1f");
      }
      if (op === "stroke") {
        const points = Array.isArray(s.points) ? s.points : null;
        if (!points || points.length < 1 || points.length > 4000)
          throw Error("A stroke needs between 1 and 4000 points");
        s.points = points;
        if (s.size !== undefined) {
          const n = Number(s.size);
          if (!Number.isFinite(n) || n < 1 || n > 400) throw Error("A brush size is 1 to 400");
          s.size = n;
        }
        if (s.opacity !== undefined) {
          const n = Number(s.opacity);
          if (!Number.isFinite(n) || n <= 0 || n > 1) throw Error("Opacity is between 0 and 1");
          s.opacity = n;
        }
      }
      if (op === "save") {
        if (s.path !== undefined) {
          if (typeof s.path !== "string" || !s.path.trim())
            throw Error("A save path is a folder and a file name");
          s.path = s.path.trim();
        }
        if (s.format !== undefined) {
          const kind = String(s.format).toLowerCase();
          if (!["png", "jpg", "jpeg"].includes(kind))
            throw Error("A drawing saves as PNG or JPEG");
          s.format = kind === "jpg" ? "jpeg" : kind;
        }
        if (s.quality !== undefined) {
          const n = Number(s.quality);
          if (!Number.isFinite(n) || n < 0.4 || n > 1) throw Error("Picture quality is 0.4 to 1");
          s.quality = n;
        }
        delete s.text;
      }
      if (op === "fill") {
        for (const field of ["x", "y"]) {
          const n = Number(s[field]);
          if (!Number.isFinite(n) || n < 0) throw Error("A fill needs where to fill");
          s[field] = n;
        }
      }
    }
    if (a === "explorer") {
      const op = s.op || "open";
      if (
        ![
          "open", "list", "up", "home", "openFile", "select", "copy", "cut",
          "paste", "rename", "newFolder", "delete", "search", "sort", "refresh", "close",
        ].includes(op)
      )
        throw Error(
          "Say what to do with the files: open, list, up, home, openFile, copy, cut, paste, rename, newFolder, delete, search, sort or close",
        );
      s.op = op;
      for (const field of ["path", "text"]) {
        if (s[field] === undefined) continue;
        if (typeof s[field] !== "string" || s[field].length > 1000)
          throw Error("Invalid " + field + " for the file explorer");
        s[field] = s[field].trim();
      }
      if (["rename", "newFolder", "search"].includes(op) && !s.text)
        throw Error(
          op === "search" ? "Say what to look for." : "Say what to call it.",
        );
      if (["rename", "newFolder"].includes(op) && /[\\/]/.test(s.text || ""))
        throw Error("A name is not a path.");
      if (op === "sort" && s.text && !["name", "size", "when", "kind"].includes(s.text))
        throw Error("Sort by name, size, when or kind.");
    }
    if (a === "terminal") {
      const op = s.op || "open";
      if (!["open", "run", "stop", "clear", "cd", "close"].includes(op))
        throw Error(
          "Say what to do in the terminal: open, run, stop, clear, cd or close",
        );
      s.op = op;
      if (op === "run") {
        const line = String(s.command ?? s.text ?? "").trim();
        if (!line || line.length > 2000)
          throw Error("A terminal step runs one command, up to 2000 characters.");
        s.command = line;
        delete s.text;
      }
      if (op === "cd") {
        const where = String(s.path ?? s.text ?? "").trim();
        if (!where) throw Error("Say which folder to move the terminal to.");
        s.path = where;
        delete s.text;
      }
      if (s.path !== undefined) {
        if (typeof s.path !== "string" || s.path.length > 1000)
          throw Error("Invalid path for the terminal");
        s.path = s.path.trim();
      }
      if (s.command !== undefined) {
        if (typeof s.command !== "string" || s.command.length > 2000)
          throw Error("A terminal step runs one command, up to 2000 characters.");
        s.command = s.command.trim();
      }
    }
    if (a === "editor") {
      const op = s.op || "open";
      if (
        !["open", "save", "insert", "setText", "find", "reload", "close"].includes(op)
      )
        throw Error(
          "Say what to do in the editor: open, save, insert, setText, find, reload or close",
        );
      s.op = op;
      if (s.path !== undefined) {
        if (typeof s.path !== "string" || s.path.length > 1000)
          throw Error("Invalid path for the editor");
        s.path = s.path.trim();
      }
      if (["open", "reload"].includes(op) && !s.path)
        throw Error("Say which file to open.");
      if (["insert", "setText", "find"].includes(op)) {
        if (typeof s.text !== "string" || !s.text.trim())
          throw Error(
            op === "find" ? "Say what to look for." : "Say what to put in the file.",
          );
        if (op === "find" && s.text.length > 400)
          throw Error("A search is one short line.");
        if (op !== "find" && s.text.length > 200_000)
          throw Error("That is too much text for one step.");
      }
      if (op === "save" && s.text !== undefined && typeof s.text !== "string")
        throw Error("Invalid text for the editor");
    }
    if (a === "music") {
      const op = s.op || "open";
      if (
        ![
          "open", "play", "pause", "toggle", "next", "prev", "playPlaylist", "queuePlaylist",
          "addShowing", "makePlaylist", "setPlaylist", "view", "shuffle", "repeat", "volume",
          "close", "state", "controls",
        ].includes(op)
      )
        throw Error(
          "Say what to do with the music: open, play, pause, next, prev, playPlaylist, queuePlaylist, addShowing, makePlaylist, setPlaylist, view, shuffle, repeat, volume",
        );
      s.op = op;
      for (const field of ["text", "name"])
        if (s[field] !== undefined) {
          if (typeof s[field] !== "string" || s[field].length > 200)
            throw Error("Invalid " + field + " for the music player");
          s[field] = s[field].trim();
        }
      if (op === "volume") {
        const n = Number(s.volume);
        if (!Number.isFinite(n) || n < 0 || n > 1) throw Error("Volume is between 0 and 1");
        s.volume = n;
      }
      if (op === "repeat" && s.mode !== undefined && !["off", "all", "one"].includes(s.mode))
        throw Error("Repeat is off, all or one");
    }
    if (a === "owner") {
      // Owner mode: he asks for it, the password opens it, and the panel shows
      // what happened. It changes what Shadow is told about who it is talking
      // to, and nothing else.
      const op = s.op || "ask";
      if (
        ![
          "ask", "on", "off", "panel", "update", "bugs", "fix", "diagnose",
          "health", "alerts", "backup", "tokens", "abilities", "settings", "set", "code",
        ].includes(op)
      )
        throw Error("Say whether owner mode goes on, goes off, or opens the panel");
      s.op = op;
      if (s.text !== undefined) {
        if (typeof s.text !== "string" || s.text.length > 60)
          throw Error("That is not the owner password");
        s.text = s.text.trim();
      }
      if (op === "on" && !s.text)
        throw Error("Ask for the password first, then send it with op on");
    }
    if (a === "language") {
      // Hindi and Hinglish are the default; English only when he asks for it.
      const wanted = String(s.text || "").trim().toLowerCase();
      const code = /^(?:hi|hi-latn|hindi|hinglish)$/.test(wanted)
        ? "hi-Latn"
        : /^(?:en|english|angrezi)$/.test(wanted)
          ? "en"
          : "";
      if (!code) throw Error("Say the language: hindi or english");
      s.text = code;
    }
    if (a === "role") {
      if (typeof s.text !== "string" || !s.text.trim() || s.text.length > 80)
        throw Error("Name the app he is asking about");
      s.text = s.text.trim();
    }
    if (a === "reader" || a === "notepad" || a === "flashcards") {
      const ops =
        a === "reader"
          ? ["open", "read", "page", "next", "prev", "find", "cards", "close", "controls", "press"]
          : a === "notepad"
            ? ["open", "new", "edit", "find", "list", "delete", "close", "controls", "press"]
            : [
                "open", "study", "reveal", "again", "got", "make", "list", "delete", "close",
                "controls", "press",
              ];
      const op = s.op || "open";
      if (!ops.includes(op))
        throw Error("Say what to do: " + ops.join(", "));
      s.op = op;
      if (s.text !== undefined) {
        if (typeof s.text !== "string" || s.text.length > 40000)
          throw Error("Invalid text for this app");
        s.text = s.text.trim();
        if (!s.text) delete s.text;
      }
      if (s.name !== undefined) {
        if (typeof s.name !== "string" || s.name.length > 200) throw Error("Invalid name");
        s.name = s.name.trim();
        if (!s.name) delete s.name;
      }
      if (s.number !== undefined) {
        const n = Number(s.number);
        if (!Number.isFinite(n) || n < 1 || n > 5000) throw Error("A page number is 1 to 5000");
        s.number = Math.round(n);
      }
      if (s.at !== undefined) {
        const n = Number(s.at);
        if (!Number.isFinite(n) || n < 0) throw Error("Invalid card");
        s.at = Math.round(n);
      }
      // A PDF has to be named to be opened, a search has to have a word, and a
      // control can only be pressed by name.
      if ((a === "reader" && ["open", "read", "find", "press"].includes(op)) ||
          (a === "notepad" && ["new", "edit", "delete", "find", "press"].includes(op)) ||
          (a === "flashcards" && ["make", "press"].includes(op))) {
        if (typeof s.text !== "string" || !s.text.trim())
          throw Error(
            a === "reader"
              ? op === "open" || op === "read"
                ? "Say which PDF to open"
                : op === "find"
                  ? "Say what to look for"
                  : "Say which control to press"
              : a === "notepad"
                ? op === "new" || op === "edit"
                  ? "Say what the note should say"
                  : op === "find"
                    ? "Say what to look for in the notes"
                    : op === "delete"
                      ? "Say which note to delete"
                      : "Say which control to press"
                : op === "make"
                  ? "Say what the cards should be made from"
                  : "Say which control to press",
          );
      }
      // Deleting a note or a card is a delete like any other, and is marked so.
      if (op === "delete") s.effect = "delete";
      delete s.chat;
      delete s.command;
      delete s.path;
      delete s.file;
    }
    if (a === "inspect") {
      if (s.text !== undefined) {
        if (typeof s.text !== "string" || s.text.length > 120)
          throw Error("Name the app in one line");
        s.text = s.text.trim();
        if (!s.text) delete s.text;
      }
      delete s.path;
      delete s.file;
    }
    if (a === "contact") {
      delete s.text;
      delete s.file;
      delete s.path;
    }
    if (a === "reel") {
      if (typeof s.text !== "string" || !s.text.trim())
        throw Error("Name the folder of photos, or list the photos");
      s.text = s.text.trim().slice(0, 4000);
      if (typeof s.path !== "string" || !s.path.trim())
        throw Error("Say where the reel should go");
      s.path = s.path.trim().slice(0, 400);
      if (s.seconds !== undefined) {
        const n = Number(s.seconds);
        if (!Number.isFinite(n) || n <= 0 || n > 30)
          throw Error("Hold each photo for 1 to 30 seconds");
        s.seconds = n;
      }
      if (s.note !== undefined) {
        if (typeof s.note !== "string" || s.note.length > 200)
          throw Error("The caption is too long");
        s.note = s.note.trim();
        if (!s.note) delete s.note;
      }
      if (s.file !== undefined) {
        if (typeof s.file !== "string" || !s.file.trim())
          throw Error("Invalid music path");
        s.file = s.file.trim().slice(0, 400);
      }
    }
    if (a === "animate") {
      const op = s.op === undefined ? "" : s.op;
      if (!["move", "slideshow", "text", "fade"].includes(op))
        throw Error("Say what to animate: move, slideshow, text or fade");
      if (op === "slideshow") {
        if (typeof s.text !== "string" || !s.text.trim())
          throw Error("A slideshow needs the pictures, one per line");
        s.text = s.text.trim();
        if (typeof s.path !== "string" || !s.path.trim())
          throw Error("A slideshow needs an output path");
        s.path = s.path.trim();
      } else {
        if (typeof s.file !== "string" || !s.file.trim())
          throw Error("Animation needs the input file");
        s.file = s.file.trim();
        if (typeof s.path !== "string" || !s.path.trim())
          throw Error("Animation needs an output path");
        s.path = s.path.trim();
      }
      if (s.seconds !== undefined) {
        const n = Number(s.seconds);
        if (!Number.isFinite(n) || n <= 0 || n > 600)
          throw Error("Give the length in seconds, under ten minutes");
        s.seconds = n;
      }
      if (op === "text" && (typeof s.text !== "string" || !s.text.trim()))
        throw Error("Moving text needs the words");
    }
    if (a === "apk") {
      const op = s.op === undefined ? "check" : s.op;
      if (!["check", "build"].includes(op))
        throw Error("Say whether to check or build the Android app");
      s.op = op;
      if (typeof s.text !== "string" || !s.text.trim())
        throw Error("Name the app, or the folder of web files to put in it");
      s.text = s.text.trim().slice(0, 200);
      if (s.path !== undefined) {
        if (typeof s.path !== "string" || !s.path.trim() || s.path.length > 400)
          throw Error("Invalid folder path");
        s.path = s.path.trim();
      }
    }
    if (a === "serve") {
      const op = s.op === undefined ? "start" : s.op;
      if (!["start", "stop", "export"].includes(op))
        throw Error("Say whether to start, stop or export the local page");
      s.op = op;
      if (op === "export") {
        if (typeof s.text !== "string" || !s.text.trim())
          throw Error("Name the folder to export");
        s.text = s.text.trim().slice(0, 400);
        if (typeof s.path !== "string" || !s.path.trim())
          throw Error("Say where the zip should go");
        s.path = s.path.trim().slice(0, 400);
      } else if (op === "start") {
        if (typeof s.text !== "string" || !s.text.trim())
          throw Error("Name the folder to serve");
        s.text = s.text.trim().slice(0, 400);
      } else delete s.text;
    }
    if (a === "recall") {
      const op = s.op === undefined ? "find" : s.op;
      if (!["find", "delete", "export"].includes(op))
        throw Error("Unsupported recall action");
      s.op = op;
      if (op === "export") {
        delete s.text;
        delete s.kind;
        if (s.path !== undefined) {
          if (typeof s.path !== "string" || !s.path.trim() || s.path.length > 400)
            throw Error("Invalid export path");
          s.path = s.path.trim();
        }
      } else {
        if (typeof s.text !== "string" || !s.text.trim() || s.text.length > 300)
          throw Error("Ask what to look for");
        s.text = s.text.trim();
        delete s.path;
        if (s.kind !== undefined && !KINDS.includes(s.kind))
          throw Error("Unknown memory kind");
        if (s.kind === undefined) delete s.kind;
      }
    }
    if (a === "plan") {
      const op = s.op === undefined ? "set" : s.op;
      if (!["set", "next", "done", "resume"].includes(op))
        throw Error("Unsupported plan action");
      s.op = op;
      if (op === "set") {
        if (typeof s.text !== "string" || !s.text.trim() || s.text.length > 1200)
          throw Error("A plan needs one line per step");
        s.text = s.text.trim();
      } else delete s.text;
    }
    if (a === "draw" || a === "sketch") s.dry = s.dry === true;
    if (a === "sketch") {
      if (s.file !== undefined) {
        if (typeof s.file !== "string" || s.file.length > 400)
          throw Error("Invalid picture path");
        s.file = s.file.trim();
        if (!s.file) delete s.file;
      }
      delete s.path;
    }
    if (a === "teach") {
      const op = s.op === undefined ? "add" : s.op;
      if (!["add", "preview", "remove", "list"].includes(op))
        throw Error("Unsupported teach action");
      s.op = op;
      if (op === "preview") {
        const ability = s.ability;
        if (!ability || typeof ability !== "object")
          throw Error("A teach step needs the ability to check");
        if (
          typeof ability.name !== "string" ||
          !ability.name.trim() ||
          ability.name.length > 60
        )
          throw Error("Invalid ability name");
        if (
          typeof ability.phrase !== "string" ||
          !ability.phrase.trim() ||
          ability.phrase.length > 120
        )
          throw Error("Invalid ability phrase");
        if (!Array.isArray(ability.steps) || !ability.steps.length)
          throw Error("An ability has 1-" + maxAbilitySteps + " steps");
        // Checked, not saved: the preview reports what the app would refuse.
        s.ability = {
          name: ability.name.trim(),
          phrase: ability.phrase.trim(),
          steps: ability.steps,
        };
      } else if (op === "add") {
        const ability = s.ability;
        if (!ability || typeof ability !== "object")
          throw Error("A teach step needs the ability to write");
        if (
          typeof ability.name !== "string" ||
          !ability.name.trim() ||
          ability.name.length > 60
        )
          throw Error("Invalid ability name");
        if (
          typeof ability.phrase !== "string" ||
          !ability.phrase.trim() ||
          ability.phrase.length > 120
        )
          throw Error("Invalid ability phrase");
        if (
          !Array.isArray(ability.steps) ||
          !ability.steps.length ||
          ability.steps.length > maxAbilitySteps
        )
          throw Error("An ability has 1-" + maxAbilitySteps + " steps");
        // An ability is a saved list, not one batch: it may hold as many
        // steps as the store keeps, so the batch limit does not apply here.
        ability.steps = validate(ability.steps, maxAbilitySteps);
        s.ability = {
          name: ability.name.trim(),
          phrase: ability.phrase.trim(),
          steps: ability.steps,
        };
      } else if (op === "remove") {
        if (typeof s.text !== "string" || !s.text.trim())
          throw Error("Name the ability to remove");
        s.text = s.text.trim().slice(0, 60);
      } else delete s.ability;
      delete s.command;
    }
    if (a === "rollback") {
      const op = s.op === undefined ? "prepare" : s.op;
      if (!["prepare", "confirm"].includes(op))
        throw Error("Unsupported rollback action");
      s.op = op;
      delete s.text;
    }
    if (a === "notes") {
      const op = s.op === undefined ? "start" : s.op;
      if (!["start", "stop"].includes(op)) throw Error("Unsupported notes action");
      s.op = op;
      s.force = s.force === true;
      delete s.text;
    }
    if (a === "whatsapp") {
      const op = s.op === undefined ? "status" : s.op;
      if (!["status", "unread", "read", "send", "link"].includes(op))
        throw Error("Unsupported WhatsApp action");
      s.op = op;
      if (["read", "send"].includes(op)) {
        if (typeof s.chat !== "string" || !s.chat.trim() || s.chat.length > 120)
          throw Error("Invalid WhatsApp chat");
        s.chat = s.chat.trim();
      } else delete s.chat;
      if (op === "send") {
        if (typeof s.text !== "string" || !s.text.trim() || s.text.length > 4000)
          throw Error("Invalid WhatsApp message");
      }
      if (op === "read") {
        if (s.limit === undefined) s.limit = 10;
        if (!Number.isInteger(s.limit) || s.limit < 1 || s.limit > 50)
          throw Error("Read 1-50 WhatsApp messages");
      } else delete s.limit;
    }
    if (a === "scroll" && (!Number.isInteger(s.dy) || Math.abs(s.dy) > 3000))
      throw Error("Invalid scroll amount");
    if (
      a === "record" &&
      (!Number.isInteger(s.seconds) || s.seconds < 1 || s.seconds > 15)
    )
      throw Error("Record 1–15 seconds");
    if (
      ["move", "label", "line", "box", "copy_region"].includes(a) ||
      x != null ||
      y != null
    ) {
      if (![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1000))
        throw Error("Invalid position");
    }
    if (
      ["box", "line", "copy_region"].includes(a) &&
      (![w, h].every((n) => Number.isFinite(n) && n > 0) ||
        x + w > 1000 ||
        y + h > 1000)
    )
      throw Error("Invalid region");
  }
  return steps;
}
module.exports = {
  chineseCommands,
  spoken,
  withoutCommandPrefix,
  local,
  normalizeShortcut,
  LocalCommands,
  programs,
  folders,
  validate,
  tool,
  maxSteps,
  capabilities,
  abilityLines,
};
