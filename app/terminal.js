// Shadow Terminal: the command panel inside Shadow. A person types a command
// and reads what it printed; Shadow runs one the same way, through the same
// control, so a command is a command whoever asked for it.
//
// A command that deletes or changes something does not start here: the panel
// shows what it would do and waits. The Run button below is the person's
// answer, and Shadow's own apply() cannot press it.
const core = window.TerminalCore;
const bridge = window.terminalBridge;

const state = {
  cwd: "",
  prompt: "$",
  output: "",
  running: false,
  pending: null,
  status: "",
  history: [],
  shell: "",
};

let cursor = -1;
let draft = "";
let pinned = true;

function el(id) {
  return document.getElementById(id);
}

function adopt(listing) {
  if (!listing) return;
  if (typeof listing.cwd === "string") state.cwd = listing.cwd;
  if (typeof listing.prompt === "string") state.prompt = listing.prompt;
  if (typeof listing.output === "string") state.output = listing.output;
  if (typeof listing.running === "boolean") state.running = listing.running;
  if (listing.pending !== undefined) state.pending = listing.pending;
  if (typeof listing.status === "string") state.status = listing.status;
  if (Array.isArray(listing.history)) state.history = listing.history;
  if (typeof listing.shell === "string") state.shell = listing.shell;
}

function render() {
  const out = el("out");
  out.textContent = state.output;
  el("where").textContent = state.cwd;
  el("prompt").textContent = state.prompt;
  el("status").textContent = state.status;
  el("shell").textContent = state.shell;
  el("stop").disabled = !state.running;
  el("clear").disabled = state.running && !state.output;
  const ask = el("ask");
  if (state.pending) {
    // The command itself, then the question: a person cannot answer a
    // question about a command they cannot see.
    el("askText").textContent =
      (state.pending.command ? state.pending.command + "  ·  " : "") +
      state.pending.question;
    ask.classList.add("open");
  } else ask.classList.remove("open");
  if (pinned) el("scroll").scrollTop = el("scroll").scrollHeight;
}

function append(text) {
  const next = state.output + String(text || "");
  state.output = core.trimToTail(next, 400_000).text;
  const out = el("out");
  out.textContent = state.output;
  if (pinned) el("scroll").scrollTop = el("scroll").scrollHeight;
}

// Everything goes through here, from a hand and from Shadow alike.
async function apply(command = {}) {
  const act = String(command.act || "open");
  if (act === "approve")
    return { ok: false, reason: "Only the person can approve a command." };
  const answer = await bridge.do(command);
  if (answer && answer.listing) adopt(answer.listing);
  render();
  return answer;
}

function runLine() {
  const box = el("line");
  const line = box.value.trim();
  if (!line) return;
  box.value = "";
  cursor = -1;
  draft = "";
  pinned = true;
  return apply({ act: "run", command: line });
}

window.TERM = {
  state: () => ({ ...state }),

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

// Output arrives while the command runs, so the panel reads like a terminal
// and not like a page that waits for the whole answer.
bridge.onData((text) => append(text));
bridge.onState((listing) => {
  adopt(listing);
  render();
});
bridge.onDone((listing) => {
  adopt(listing);
  pinned = true;
  render();
});

el("line").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    runLine();
    return;
  }
  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
    event.preventDefault();
    const box = event.target;
    if (cursor === -1) draft = box.value;
    const step = core.historyStep(state.history, cursor, event.key === "ArrowUp" ? -1 : 1, draft);
    cursor = step.index;
    box.value = step.text;
    box.setSelectionRange(box.value.length, box.value.length);
  }
});

el("line").addEventListener("focus", () => {
  pinned = true;
});

el("scroll").addEventListener("scroll", () => {
  const box = el("scroll");
  pinned = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
});

document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "l") {
    event.preventDefault();
    apply({ act: "clear" });
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c" && state.running) {
    event.preventDefault();
    apply({ act: "stop" });
  }
});

el("stop").addEventListener("click", () => apply({ act: "stop" }));
el("clear").addEventListener("click", () => apply({ act: "clear" }));
el("askRun").addEventListener("click", async () => {
  // The person's own click. Shadow cannot reach this: its apply() refuses
  // "approve" in so many words.
  const answer = await bridge.do({ act: "approve" });
  if (answer && answer.listing) adopt(answer.listing);
  render();
});
el("askNo").addEventListener("click", () => apply({ act: "cancel" }));

// The window is already open in a folder; ask it where and what it holds.
apply({ act: "open" }).then(() => el("line").focus());
