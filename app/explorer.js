// Shadow Files: the file manager inside Shadow. A person can browse, open,
// copy, move, rename, delete and make folders; Shadow does the same through the
// same controls, by name, so nothing is ever a click at a guessed pixel.
//
// The work itself is in explorer-window.js, because that is where the disk is.
// This page shows what it says and asks the person the questions that are the
// person's to answer: a name, and whether to throw something away.
const core = window.ExplorerCore;
const bridge = window.explorerBridge;

const state = {
  dir: "",
  rows: [],
  showing: [],
  selected: "",
  clipboard: null,
  sort: { by: "name", dir: 1 },
  query: "",
  pending: null,
  note: "",
  crumbs: [],
  summary: "",
  up: null,
};

let places = [];

function el(id) {
  return document.getElementById(id);
}

function adopt(listing) {
  if (!listing) return;
  Object.assign(state, {
    dir: listing.dir || state.dir,
    rows: Array.isArray(listing.rows) ? listing.rows : state.rows,
    showing: Array.isArray(listing.showing) ? listing.showing : state.showing,
    selected: listing.selected || "",
    clipboard: listing.clipboard || null,
    sort: listing.sort || state.sort,
    query: listing.query || "",
    pending: listing.pending || null,
    crumbs: Array.isArray(listing.crumbs) ? listing.crumbs : state.crumbs,
    summary: listing.summary || "",
    up: listing.up === undefined ? state.up : listing.up,
  });
}

function note(text) {
  state.note = String(text || "");
  const line = el("status");
  if (line) line.textContent = state.note || clipLine();
}

// What the bottom line says when nothing has just happened: what is copied,
// and nothing at all when nothing is.
function clipLine() {
  if (!state.clipboard) return "";
  const names = state.clipboard.names.join(", ");
  return (state.clipboard.mode === "cut" ? "Cut " : "Copied ") + names;
}

function badgeClass(row) {
  if (row.folder) return "dir";
  if (row.kind === "image") return "img";
  if (row.kind === "code") return "code";
  if (row.kind === "audio") return "audio";
  if (row.kind === "video") return "video";
  if (row.kind === "document" || row.kind === "archive") return "doc";
  return "";
}

function render() {
  // Where we are.
  const crumbs = el("crumbs");
  crumbs.replaceChildren();
  for (const piece of state.crumbs) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = piece.label;
    button.dataset.act = "go";
    button.dataset.path = piece.path;
    button.title = piece.path;
    button.addEventListener("click", () => apply({ act: "open", path: piece.path }));
    const last = piece === state.crumbs[state.crumbs.length - 1];
    if (last) button.className = "here";
    crumbs.append(button);
    if (!last) {
      const sep = document.createElement("i");
      sep.textContent = "›";
      crumbs.append(sep);
    }
  }

  // The places worth starting from.
  const side = el("places");
  side.replaceChildren();
  const heading = document.createElement("h4");
  heading.textContent = "Places";
  side.append(heading);
  for (const place of places) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = place.label;
    button.title = place.path;
    button.dataset.act = "place";
    button.dataset.path = place.path;
    if (state.dir.toLowerCase() === String(place.path).toLowerCase())
      button.setAttribute("aria-current", "true");
    button.addEventListener("click", () => apply({ act: "open", path: place.path }));
    side.append(button);
  }

  // What is in it.
  const list = el("list");
  list.replaceChildren();
  if (!state.showing.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = state.rows.length
      ? "Nothing in this folder matches that."
      : "This folder is empty.";
    list.append(empty);
  }
  for (const row of state.showing) {
    const line = document.createElement("button");
    line.type = "button";
    line.className = "row";
    line.setAttribute("role", "option");
    line.setAttribute("aria-selected", String(row.path === state.selected));
    line.dataset.act = "entry";
    line.dataset.path = row.path;
    line.title = row.path;

    const badge = document.createElement("span");
    badge.className = "badge " + badgeClass(row);
    badge.textContent = core.badgeOf(row.name, row.folder);

    const name = document.createElement("span");
    name.className = "nm";
    name.textContent = row.name;
    name.dataset.brandKeep = "";

    const size = document.createElement("span");
    size.className = "sz";
    size.textContent = row.folder ? "" : core.humanSize(row.size);

    const when = document.createElement("span");
    when.className = "mt";
    when.textContent = core.when(row.at);

    line.append(badge, name, size, when);
    line.addEventListener("click", () => apply({ act: "select", path: row.path }));
    line.addEventListener("dblclick", () =>
      apply({ act: row.folder ? "open" : "openFile", path: row.path }),
    );
    list.append(line);
  }

  el("up").disabled = !state.up;
  el("search").value = state.query;
  el("summary").textContent = state.summary;
  el("status").textContent = state.note || clipLine();
  renderBar();
}

// The row of things that can be done with what is selected.
function renderBar() {
  const bar = el("bar");
  if (!bar) return;
  const hasPick = Boolean(state.selected);
  const picked = state.rows.find((row) => row.path === state.selected);
  bar.replaceChildren();
  const add = (act, label, options = {}) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tool" + (options.primary ? " primary" : "");
    button.textContent = label;
    button.dataset.act = act;
    button.disabled = options.disabled === true;
    button.addEventListener("click", () => {
      if (options.onClick) return options.onClick();
      if (act === "delete") return askDelete();
      if (act === "rename") return askRename();
      if (act === "newFolder") return askNewFolder();
      apply({ act });
    });
    bar.append(button);
    return button;
  };
  add("openFile", "Open", { disabled: !hasPick, primary: true });
  add("copy", "Copy", { disabled: !hasPick });
  add("cut", "Cut", { disabled: !hasPick });
  add("paste", "Paste", { disabled: !state.clipboard });
  add("rename", "Rename", { disabled: !hasPick });
  add("delete", "Delete", { disabled: !hasPick });
  const order = core.SORTS;
  add("sort", "Sort: " + state.sort.by, {
    onClick: () =>
      apply({
        act: "sort",
        text: order[(order.indexOf(state.sort.by) + 1) % order.length],
      }),
  });
  if (picked) {
    const where = document.createElement("span");
    where.className = "pick";
    where.textContent = picked.name;
    where.dataset.brandKeep = "";
    bar.append(where);
  }
}

// The one dialog in the window: a name to type, or a question to answer.
let askMode = "rename";

function openAsk(mode, { title, text, value = "", why = "", ok = "OK", input = true }) {
  askMode = mode;
  el("askTitle").textContent = title;
  el("askText").textContent = text;
  el("askWhy").textContent = why;
  const box = el("askInput");
  box.style.display = input ? "" : "none";
  box.value = value;
  el("askOk").textContent = ok;
  const dialog = el("ask");
  dialog.showModal();
  if (input) {
    box.focus();
    box.select();
  } else el("askOk").focus();
}

function askRename() {
  const row = state.rows.find((item) => item.path === state.selected);
  if (!row) return;
  openAsk("rename", {
    title: "Rename",
    text: "A new name for this " + (row.folder ? "folder" : "file") + ".",
    value: row.name,
    ok: "Rename",
  });
}

function askNewFolder() {
  const taken = state.rows.map((row) => row.name);
  openAsk("newFolder", {
    title: "New folder",
    text: "What should it be called?",
    value: core.freeName("New folder", taken),
    ok: "Make it",
  });
}

function askDelete() {
  const row = state.rows.find((item) => item.path === state.selected);
  if (!row) return;
  openAsk("approve", {
    title: "Delete",
    text: core.questionFor({ name: row.name, folder: row.folder }),
    input: false,
    ok: "Move to Recycle Bin",
  });
}

// The one question that needs the person's click: a deletion, or a program
// that would run. Shadow's apply() refuses "approve", so this is theirs.
function askFor(answer) {
  const kind = answer.listing && answer.listing.pending ? answer.listing.pending.kind : "delete";
  openAsk("approve", {
    title: kind === "open" ? "Run it" : "Delete",
    text: answer.question,
    input: false,
    ok: kind === "open" ? "Run it" : "Move to Recycle Bin",
  });
}

async function confirmAsk() {
  const dialog = el("ask");
  const value = el("askInput").value;
  if (askMode === "approve") {
    dialog.close();
    // The person's own click. Shadow cannot reach this: its apply() refuses
    // "approve" in so many words.
    const answer = await bridge.do({ act: "approve" });
    if (answer && answer.listing) adopt(answer.listing);
    note(answer && (answer.text || answer.reason) || "");
    render();
    return;
  }
  if (askMode === "rename") {
    const answer = await apply({ act: "rename", text: value });
    if (answer && answer.ok) dialog.close();
    else el("askWhy").textContent = (answer && answer.reason) || "That name cannot be used.";
    return;
  }
  const answer = await apply({ act: "newFolder", text: value });
  if (answer && answer.ok) dialog.close();
  else el("askWhy").textContent = (answer && answer.reason) || "That name cannot be used.";
}

// Everything goes through here, from a hand and from Shadow alike.
async function apply(command = {}) {
  const act = String(command.act || "open");
  if (act === "approve")
    return { ok: false, reason: "Only the person can approve a deletion." };
  if (act === "cancel") {
    el("ask").close();
    const answer = await bridge.do({ act: "cancel" });
    if (answer && answer.listing) adopt(answer.listing);
    render();
    return answer;
  }
  const answer = await bridge.do(command);
  if (answer && answer.listing) adopt(answer.listing);
  note((answer && (answer.text || answer.reason)) || "");
  if (answer && answer.waiting) askFor(answer);
  render();
  return answer;
}

// What Shadow reads: the controls on screen, with where they are.
window.FILES = {
  state: () => ({ ...state }),

  controls() {
    const list = [];
    for (const element of document.querySelectorAll("[data-act]")) {
      const rect = element.getBoundingClientRect();
      if (!rect.width && !rect.height) continue;
      const label = (
        element.textContent ||
        element.value ||
        element.title ||
        element.placeholder ||
        ""
      )
        .trim()
        .slice(0, 60);
      const control = {
        act: element.dataset.act,
        label,
        x: Math.round(rect.x + rect.width / 2),
        y: Math.round(rect.y + rect.height / 2),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      };
      if (element.dataset.path) control.path = element.dataset.path;
      list.push(control);
    }
    return list;
  },

  apply,
};

// A hand on the keyboard, for the things a file manager is expected to do.
document.addEventListener("keydown", (event) => {
  const dialog = el("ask");
  if (dialog.open) {
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
      apply({ act: "cancel" });
    }
    if (event.key === "Enter" && askMode !== "approve") {
      event.preventDefault();
      confirmAsk();
    }
    return;
  }
  if (event.target && event.target.id === "search") {
    if (event.key === "Escape") {
      event.target.value = "";
      apply({ act: "search", text: "" });
    }
    return;
  }
  const picked = state.rows.find((row) => row.path === state.selected);
  if (event.key === "Backspace") {
    event.preventDefault();
    apply({ act: "up" });
  } else if (event.key === "Enter" && picked) {
    event.preventDefault();
    apply({ act: picked.folder ? "open" : "openFile", path: picked.path });
  } else if (event.key === "Delete" && picked) {
    event.preventDefault();
    askDelete();
  } else if (event.key === "F2" && picked) {
    event.preventDefault();
    askRename();
  } else if (event.key === "F5") {
    event.preventDefault();
    apply({ act: "refresh" });
  } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c" && picked) {
    apply({ act: "copy" });
  } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "x" && picked) {
    apply({ act: "cut" });
  } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") {
    apply({ act: "paste" });
  }
});

el("search").addEventListener("input", (event) =>
  apply({ act: "search", text: event.target.value }),
);
el("search").addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.target.value = "";
    apply({ act: "search", text: "" });
  }
});
el("up").addEventListener("click", () => apply({ act: "up" }));
el("home").addEventListener("click", () => apply({ act: "home" }));
el("newFolder").addEventListener("click", () => askNewFolder());
el("refresh").addEventListener("click", () => apply({ act: "refresh" }));
el("askOk").addEventListener("click", () => confirmAsk());
el("askCancel").addEventListener("click", () => {
  el("ask").close();
  apply({ act: "cancel" });
});
el("ask").addEventListener("cancel", () => apply({ act: "cancel" }));

// The window opens on a listing it was given before the page was ready.
async function start() {
  places = (await bridge.places()) || [];
  const answer = await bridge.do({ act: "list" });
  if (answer && answer.listing) adopt(answer.listing);
  note(answer && (answer.reason || "") || "");
  render();
}

start().catch(() => {
  note("Could not read that folder.");
  render();
});
