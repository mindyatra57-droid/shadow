// Shadow Editor: the text editor inside Shadow. A person opens a file, types in
// it and saves it; Shadow does the same through the same controls, so what it
// writes is a real change in a real file and never a guess.
//
// The text lives here, because this is where the person types. The disk lives
// in editor-window.js. Saving checks the file first: if it changed under the
// window, the person is asked instead of one version quietly replacing another.
const core = window.EditorCore;
const bridge = window.editorBridge;

const state = {
  path: "",
  name: "",
  language: "text",
  bytes: 0,
  saved: "",
  opened: null,
  note: "",
  found: { count: 0, index: -1 },
};

const LARGE = 400_000;

function el(id) {
  return document.getElementById(id);
}

function value() {
  return el("text").value;
}

function dirty() {
  return Boolean(state.path) && value() !== state.saved;
}

function note(text) {
  state.note = String(text || "");
  el("note").textContent = state.note;
}

// The coloured copy behind the box. It is the same text, so the only thing it
// changes is the colour of the words.
function paint() {
  const body = value();
  const code = el("code");
  if (!body) {
    code.replaceChildren();
    return;
  }
  if (body.length > LARGE || core.countLines(body) > 6000) {
    // A very large file is shown plainly: colouring it would cost more than
    // the colour is worth.
    code.textContent = body;
    return;
  }
  const lines = core.tokenize(body, state.language);
  const fragment = document.createDocumentFragment();
  lines.forEach((tokens, index) => {
    for (const token of tokens) {
      if (token.t === "plain") fragment.append(token.v);
      else {
        const span = document.createElement("span");
        span.className = "t-" + token.t;
        span.textContent = token.v;
        fragment.append(span);
      }
    }
    if (index < lines.length - 1) fragment.append("\n");
  });
  code.replaceChildren(fragment);
}

function gutter() {
  const lines = core.countLines(value());
  const numbers = [];
  for (let line = 1; line <= lines; line += 1) numbers.push(line);
  el("gutter").textContent = numbers.join("\n");
}

function statusBar() {
  const box = el("text");
  const at = core.lineCol(value(), box.selectionStart);
  el("at").textContent = at.line + ":" + at.column;
  el("count").textContent = core.countLines(value()) + " lines";
  el("lang").textContent = state.language;
  el("size").textContent = state.bytes ? (state.bytes / 1024).toFixed(1) + " KB" : "";
  el("dirty").textContent = dirty() ? "unsaved changes" : "saved";
  el("dirty").style.color = dirty() ? "var(--dot)" : "var(--soft)";
  el("save").disabled = !state.path || !dirty();
  el("reload").disabled = !state.path;
  el("empty").style.display = state.path ? "none" : "";
  el("file").replaceChildren();
  if (state.path) {
    const name = document.createElement("b");
    name.textContent = state.name;
    const where = document.createElement("span");
    where.textContent = "  " + state.path;
    el("file").append(name, where);
  } else {
    el("file").textContent = "No file open";
  }
}

function sync() {
  const box = el("text");
  const code = el("code");
  code.scrollTop = box.scrollTop;
  code.scrollLeft = box.scrollLeft;
  el("gutter").scrollTop = box.scrollTop;
}

let queued = false;
function refresh() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    paint();
    gutter();
    statusBar();
    sync();
  });
}

function adopt(answer) {
  if (!answer || answer.ok === false) return;
  if (typeof answer.text !== "string") return;
  state.path = answer.path || state.path;
  state.name = answer.name || core.nameOf(state.path);
  state.language = answer.language || core.languageOf(state.path);
  state.bytes = Number(answer.bytes) || 0;
  state.saved = answer.text;
  el("text").value = answer.text;
  el("text").setSelectionRange(0, 0);
  el("text").scrollTop = 0;
  refresh();
}

// Typing, replacing and finding happen here, where the text is.
function local(command) {
  const act = command.act;
  if (!["insert", "setText", "find"].includes(act)) return null;
  const box = el("text");
  if (!state.path) return { ok: false, reason: "Open a file first." };
  if (act === "insert") {
    const text = String(command.text ?? "");
    if (!text) return { ok: false, reason: "There is nothing to type." };
    const start = box.selectionStart;
    box.setRangeText(text, start, box.selectionEnd, "end");
    refresh();
    return { ok: true, at: core.lineCol(box.value, box.selectionStart).line };
  }
  if (act === "setText") {
    box.value = String(command.text ?? "");
    box.setSelectionRange(box.value.length, box.value.length);
    refresh();
    return { ok: true, lines: core.countLines(box.value) };
  }
  if (act === "find") {
    const found = core.find(box.value, command.text, box.selectionEnd);
    state.found = found;
    if (found.index >= 0) {
      const length = String(command.text || "").length;
      box.focus();
      box.setSelectionRange(found.index, found.index + length);
      const at = core.lineCol(box.value, found.index);
      box.scrollTop = Math.max(0, (at.line - 1) * 20 - box.clientHeight / 2);
      sync();
      statusBar();
      return { ok: true, count: found.count, index: found.index, line: at.line };
    }
    return { ok: true, count: 0, index: -1, line: 0 };
  }
  return null;
}

// Everything goes through here, from a hand and from Shadow alike.
async function apply(command = {}) {
  const act = String(command.act || "open");
  if (act === "approve")
    return { ok: false, reason: "Only the person can approve this." };
  if (act === "cancel") {
    el("ask").close();
    return { ok: true };
  }
  const handled = local(command);
  if (handled) return handled;
  if (act === "open") {
    const answer = await bridge.do({ act: "open", path: command.path || command.text });
    if (answer && answer.ok) {
      adopt(answer);
      note("Opened " + answer.name + ".");
    } else note((answer && answer.reason) || "Could not open that.");
    return answer;
  }
  if (act === "save") {
    const answer = await bridge.do({
      act: "save",
      path: state.path,
      text: value(),
      overwrite: command.overwrite === true,
    });
    if (answer && answer.ok) {
      state.saved = value();
      state.bytes = answer.bytes || state.bytes;
      note(answer.text || "Saved.");
      refresh();
    } else if (answer && answer.needsOverwrite) {
      el("askText").textContent = answer.reason;
      el("ask").showModal();
    } else note((answer && answer.reason) || "Could not save.");
    return answer;
  }
  if (act === "reload") {
    const answer = await bridge.do({ act: "reload" });
    if (answer && answer.ok) {
      adopt(answer);
      note("Reloaded " + answer.name + " from disk.");
    } else note((answer && answer.reason) || "Could not reload.");
    return answer;
  }
  return { ok: false, reason: "That is not something the editor can do: " + act };
}

window.EDITOR = {
  state: () => ({
    ...state,
    text: value(),
    saved: state.saved,
    dirty: dirty(),
    lines: core.countLines(value()),
    line: core.lineCol(value(), el("text").selectionStart).line,
    column: core.lineCol(value(), el("text").selectionStart).column,
  }),

  controls() {
    const list = [];
    for (const element of document.querySelectorAll("[data-act]")) {
      const rect = element.getBoundingClientRect();
      if (!rect.width && !rect.height) continue;
      list.push({
        act: element.dataset.act,
        label: (
          element.textContent ||
          element.value ||
          element.title ||
          element.placeholder ||
          ""
        )
          .trim()
          .slice(0, 60),
        x: Math.round(rect.x + rect.width / 2),
        y: Math.round(rect.y + rect.height / 2),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      });
    }
    return list;
  },

  apply,
};

el("text").addEventListener("input", () => {
  state.found = { count: 0, index: -1 };
  refresh();
});
el("text").addEventListener("scroll", sync);
el("text").addEventListener("keyup", statusBar);
el("text").addEventListener("click", statusBar);
document.addEventListener("selectionchange", () => {
  if (document.activeElement === el("text")) statusBar();
});

el("text").addEventListener("keydown", (event) => {
  if (event.key === "Tab") {
    event.preventDefault();
    const box = event.target;
    const indented = core.indent(box.value, box.selectionStart, box.selectionEnd, 2);
    box.value = indented.text;
    box.setSelectionRange(indented.start, indented.end);
    refresh();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    apply({ act: "save" });
  }
});

el("find").addEventListener("keydown", async (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    // The answer is a promise: without waiting for it, `count` was always
    // undefined, so every search said "Nothing matches that" even when it had
    // just found and selected the words.
    const answer = await apply({ act: "find", text: event.target.value });
    if (!answer) return;
    if (!answer.count) return note("Nothing matches that.");
    note(
      answer.count +
        (answer.count === 1 ? " match" : " matches") +
        ", at line " +
        answer.line +
        ".",
    );
  }
});
el("find").addEventListener("input", (event) => {
  if (!event.target.value) {
    state.found = { count: 0, index: -1 };
    statusBar();
  }
});

el("save").addEventListener("click", () => apply({ act: "save" }));
el("reload").addEventListener("click", () => apply({ act: "reload" }));
el("askOver").addEventListener("click", async () => {
  el("ask").close();
  await apply({ act: "save", overwrite: true });
});
el("askReload").addEventListener("click", async () => {
  el("ask").close();
  await apply({ act: "reload" });
});
el("askCancel").addEventListener("click", () => el("ask").close());

refresh();
