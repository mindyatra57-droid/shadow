// What each of his apps is for, and which of Shadow's own apps does that job.
//
// He named ten: Paint, VS Code, VLC, PowerShell, Chrome, Notepad, File Explorer,
// Python, Git and OBS Studio. Each one is a job, not a program: drawing, music,
// reading, writing, files, commands, browsing, recording. Shadow does the job in
// its own app where it has one, and drives the real program where it does not.
// This map is what lets it answer "I can do that" or "that one needs the
// program on your PC" instead of guessing.

const ROLES = [
  {
    role: "draw",
    does: "draw a picture and save it",
    inside: { app: "studio", action: "paint" },
    outside: ["Paint", "MS Paint", "mspaint", "Paint 3D"],
  },
  {
    role: "music",
    does: "play music, make playlists and queue songs",
    inside: { app: "music", action: "music" },
    outside: ["VLC", "VLC Media Player", "Windows Media Player", "Spotify"],
  },
  {
    role: "read",
    does: "read a PDF's words and answer from them",
    inside: { app: "reader", action: "pdf" },
    outside: [],
  },
  {
    role: "notes",
    does: "keep notes and find them again",
    inside: { app: "notes", action: "note" },
    outside: ["Notepad", "Notepad++", "Word"],
  },
  {
    role: "cards",
    does: "make flashcards and ask them back",
    inside: { app: "cards", action: "cards" },
    outside: [],
  },
  {
    role: "files",
    does: "list, find, copy, move, rename and delete files",
    inside: { app: "files", action: "file" },
    outside: ["File Explorer", "Explorer", "Files"],
  },
  {
    role: "commands",
    does: "run commands, Python and Git",
    inside: { app: "terminal", action: "run" },
    outside: ["PowerShell", "Windows Terminal", "Command Prompt", "cmd", "Terminal"],
  },
  {
    role: "write",
    does: "write and edit text and code",
    inside: { app: "editor", action: "editor" },
    outside: ["VS Code", "Visual Studio Code", "code", "Sublime Text"],
  },
  {
    role: "web",
    does: "read pages, search and research",
    inside: { app: "browser", action: "web" },
    outside: ["Chrome", "Edge", "Firefox", "Brave"],
  },
  {
    role: "record",
    does: "record the screen and edit video",
    inside: { app: "recorder", action: "record" },
    outside: ["OBS Studio", "OBS", "Snipping Tool"],
  },
];

function tidy(text) {
  return String(text || "").trim().toLowerCase();
}

// An alias counts as a whole word, not as any run of letters inside a longer
// name: "obsidian" is not OBS, and "notepad++" is still Notepad.
function names(text, alias) {
  const word = tidy(alias).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("(?:^|[^a-z0-9])" + word + "(?:$|[^a-z0-9])").test(text);
}

// "OBS", "obs studio", "paint", "vs code", "python", "git" all land somewhere.
function forName(name) {
  const asked = tidy(name);
  if (!asked) return null;
  for (const entry of ROLES) {
    if (entry.role === asked) return entry;
    if (entry.inside && tidy(entry.inside.app) === asked) return entry;
    for (const alias of entry.outside)
      if (tidy(alias) === asked || names(asked, alias)) return entry;
  }
  // Python and Git are jobs the terminal does, not apps of their own.
  if (/\b(python|pip|git|node|npm|powershell)\b/.test(asked))
    return ROLES.find((entry) => entry.role === "commands");
  return null;
}

// What Shadow can honestly say about one of his apps.
function answer(name) {
  const entry = forName(name);
  if (!entry)
    return {
      known: false,
      line: "I do not have an app for that. I can open it by name if it is installed.",
    };
  const own = entry.inside && entry.inside.action;
  return {
    known: true,
    role: entry.role,
    does: entry.does,
    app: own ? entry.inside.app : null,
    action: own || null,
    outside: entry.outside.slice(0, 3),
    line: own
      ? "That is " + entry.does + ", and I do it in my own " + entry.inside.app + " app."
      : "That is " + entry.does + ", and I drive " + (entry.outside[0] || "the program on your PC") + " for it.",
  };
}

function list() {
  return ROLES.map((entry) => ({
    role: entry.role,
    does: entry.does,
    inside: entry.inside ? entry.inside.app : null,
    action: entry.inside ? entry.inside.action : null,
    outside: entry.outside.slice(0, 2),
  }));
}

// One line for the model, so it knows which app it is using before it starts.
function describe() {
  return ROLES.map(
    (entry) =>
      entry.role +
      " (" +
      entry.does +
      "): " +
      (entry.inside && entry.inside.action
        ? "my own " + entry.inside.app + " app"
        : entry.outside[0]
          ? "the " + entry.outside[0] + " on this PC"
          : "nothing yet"),
  ).join("; ");
}

module.exports = { ROLES, forName, answer, list, describe };
