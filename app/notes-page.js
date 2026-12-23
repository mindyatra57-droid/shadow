// Shadow Notes: general notes, not only class notes. A person writes, edits,
// lists and searches them; Shadow does the same through the named controls, so
// "make a note that the fee is due Friday" is one action.
//
// The page draws and keeps what is being typed. Every note it shows was saved
// through the app's own memory, so a note Shadow wrote by voice is here too.
const state = {
  notes: [],
  selected: 0,
  query: "",
  title: "",
  text: "",
  dirty: false,
  search: 0,
};

const $ = (id) => document.getElementById(id);

function note(text) {
  $("status").textContent = text || "";
}

function selected() {
  return state.notes.find((item) => item.at === state.selected) || null;
}

function renderList() {
  const list = $("list");
  list.replaceChildren();
  if (!state.notes.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = state.query ? "Nothing matches that." : "No notes yet. Write the first one.";
    list.append(empty);
    return;
  }
  for (const item of state.notes) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "row";
    row.dataset.act = "open:" + item.at;
    row.setAttribute("aria-pressed", String(item.at === state.selected));
    const title = document.createElement("b");
    title.textContent = item.title;
    const words = document.createElement("span");
    words.textContent = item.preview || "Empty note";
    const day = document.createElement("i");
    day.textContent = item.day + (item.words ? " · " + item.words + " words" : "");
    row.append(title, words, day);
    row.onclick = () => window.NOTES.apply({ act: "open", at: item.at });
    list.append(row);
  }
}

function renderEditor() {
  $("title").value = state.title;
  $("text").value = state.text;
  $("delete").disabled = !state.selected;
  $("save").textContent = state.selected ? "Save" : "Save new note";
}

function render() {
  $("find").value = state.query;
  renderList();
  renderEditor();
}

// Shadow's view of a note, for a one-sentence answer.
function summary() {
  return {
    selected: state.selected,
    title: state.title,
    notes: state.notes.length,
    words: (state.text.match(/[\p{L}\p{N}]+/gu) || []).length,
    dirty: state.dirty,
  };
}

window.NOTES = {
  state: () => summary(),

  controls() {
    const list = [];
    for (const element of document.querySelectorAll("[data-act]")) {
      const rect = element.getBoundingClientRect();
      if (!rect.width && !rect.height) continue;
      list.push({
        act: element.dataset.act,
        label: (element.textContent || element.value || element.title || "").trim().slice(0, 60),
        x: Math.round(rect.x + rect.width / 2),
        y: Math.round(rect.y + rect.height / 2),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      });
    }
    return list;
  },

  // What the app already had, handed over once when the window opens.
  setNotes(notes = []) {
    state.notes = Array.isArray(notes) ? notes : [];
    if (!selected() && state.notes.length) {
      const first = state.notes[0];
      state.selected = first.at;
      state.title = first.title;
      state.text = first.text;
    }
    render();
    return summary();
  },

  async apply(command = {}) {
    const act = String(command.act || "");
    try {
      if (act === "load") {
        state.query = String(command.query || "");
        return { ok: true, ...window.NOTES.setNotes(command.notes || []) };
      }
      if (act === "open") {
        const found = state.notes.find((item) => item.at === Number(command.at));
        if (!found) return { ok: false, reason: "That note is not in the list." };
        state.selected = found.at;
        state.title = found.title;
        state.text = found.text;
        state.dirty = false;
        render();
        return { ok: true, at: found.at, title: found.title };
      }
      if (act === "new") {
        state.selected = 0;
        state.title = String(command.title || "");
        state.text = String(command.text || "");
        state.dirty = true;
        render();
        return { ok: true, at: 0 };
      }
      if (act === "title") {
        state.title = String(command.text || "");
        state.dirty = true;
        return { ok: true };
      }
      if (act === "text") {
        state.text = String(command.text || "");
        state.dirty = true;
        return { ok: true };
      }
      if (act === "save") {
        if (command.title !== undefined) state.title = String(command.title || "");
        if (command.text !== undefined) state.text = String(command.text || "");
        if (!state.text.trim()) return { ok: false, reason: "A note needs some words in it." };
        if (!window.studyBridge) return { ok: false, reason: "Saving needs the app window." };
        const answer = await window.studyBridge.notesSave({
          at: state.selected || 0,
          title: state.title,
          text: state.text,
        });
        if (!answer || !answer.ok) return { ok: false, reason: (answer && answer.reason) || "The note was not saved." };
        state.notes = answer.notes || state.notes;
        state.selected = answer.at;
        state.title = answer.title;
        state.text = answer.text;
        state.dirty = false;
        render();
        note(answer.amended ? "Saved: " + answer.title : "Note saved: " + answer.title);
        return { ok: true, at: answer.at, title: answer.title };
      }
      if (act === "delete") {
        if (!state.selected) return { ok: false, reason: "There is no saved note open to delete." };
        if (!window.studyBridge) return { ok: false, reason: "Deleting needs the app window." };
        const answer = await window.studyBridge.notesDelete(state.selected);
        if (!answer || !answer.ok) return { ok: false, reason: (answer && answer.reason) || "That note was not deleted." };
        state.notes = answer.notes || [];
        state.selected = 0;
        state.title = "";
        state.text = "";
        state.dirty = false;
        render();
        note("Deleted that note.");
        return { ok: true, deleted: true, notes: state.notes.length };
      }
      if (act === "find") {
        state.query = String(command.text || "");
        if (!window.studyBridge) return { ok: false, reason: "Searching needs the app window." };
        // A search runs on every keystroke and its answer comes back later, so
        // two searches can land out of order: the slower, older answer would
        // replace the list the person is now looking at, and could clear the
        // note open in the editor on its way through. Only the answer to the
        // latest search is allowed to do anything.
        const seq = ++state.search;
        const found = await window.studyBridge.notesLoad(state.query);
        if (seq !== state.search)
          return { ok: true, stale: true, notes: state.notes.length };
        state.notes = found || [];
        if (!selected()) {
          state.selected = 0;
          state.title = "";
          state.text = "";
        }
        render();
        return { ok: true, notes: state.notes.length };
      }
      if (act === "cards") {
        const text = (state.title ? state.title + "\n" : "") + state.text;
        if (!state.text.trim()) return { ok: false, reason: "There are no words in this note to make cards from." };
        if (!window.studyBridge) return { ok: false, reason: "Making cards needs the app window." };
        const answer = await window.studyBridge.notesCards({ text, name: state.title || "Note" });
        note(answer && answer.result ? answer.result : "");
        return answer;
      }
      if (act === "close") {
        if (window.studyBridge) window.studyBridge.close();
        return { ok: true };
      }
      throw Error("This screen cannot do that: " + act);
    } catch (error) {
      note(error.message);
      return { ok: false, reason: error.message };
    }
  },
};

$("new").onclick = () => window.NOTES.apply({ act: "new" });
$("save").onclick = () => window.NOTES.apply({ act: "save" });
$("delete").onclick = () => window.NOTES.apply({ act: "delete" });
$("cards").onclick = () => window.NOTES.apply({ act: "cards" });
$("find").oninput = () => window.NOTES.apply({ act: "find", text: $("find").value });
$("title").oninput = () => {
  state.title = $("title").value;
  state.dirty = true;
};
$("text").oninput = () => {
  state.text = $("text").value;
  state.dirty = true;
};
render();
