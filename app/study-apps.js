// The three apps Shadow keeps for reading and remembering: the PDF reader, the
// notes screen and the flashcards screen. One module, one function, because the
// app's own action chain calls exactly one place for all three.
//
// Nothing here decides anything about a PDF, a note or a card: the core modules
// do that, and this opens the window and answers in one sentence. Every answer
// says plainly when a thing cannot be done instead of returning an empty result
// that looks like success.
const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const path = require("node:path");
const reader = require("./reader-window");
const notes = require("./notes-window");
const cards = require("./cards-window");
const notesCore = require("./notes-core");
const cardsCore = require("./cards-core");
const knowledge = require("./knowledge");

const ACTIONS = new Set(["reader", "notepad", "flashcards"]);
const OPS = {
  reader: ["open", "page", "next", "prev", "find", "cards", "read", "close", "controls", "press"],
  notepad: ["open", "new", "edit", "find", "list", "delete", "close", "controls", "press"],
  flashcards: ["open", "study", "reveal", "again", "got", "make", "list", "delete", "close", "controls", "press"],
};

let wired = false;
let context = null;

function one(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

function wire() {
  if (wired) return;
  wired = true;

  // A PDF is picked the way any other file is: the person chooses it.
  ipcMain.handle("study:pick", async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) || undefined;
    const picked = await dialog.showOpenDialog(win, {
      title: "Open a PDF",
      properties: ["openFile"],
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (picked.canceled || !picked.filePaths[0]) return { ok: false, canceled: true };
    try {
      const opened = reader.load(picked.filePaths[0]);
      const shown = await reader.show();
      return { ok: true, ...opened, book: reader.view(), page: shown && shown.page };
    } catch (error) {
      return { ok: false, reason: error.message };
    }
  });

  ipcMain.handle("study:close", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) win.close();
    return { ok: true };
  });

  ipcMain.handle("study:readerFind", (event, query) => reader.find(query));
  ipcMain.handle("study:readerCards", async (event, payload) => makeCards(payload));
  ipcMain.handle("study:notesLoad", (event, query) => notes.list(query));
  ipcMain.handle("study:notesSave", async (event, note) => notes.save(note));
  ipcMain.handle("study:notesDelete", async (event, at) => notes.remove(at));
  ipcMain.handle("study:notesCards", async (event, payload) => makeCards(payload));
  ipcMain.handle("study:cardsLoad", () => ({ cards: cards.list(), history: cards.history() }));
  ipcMain.handle("study:cardsGrade", async (event, grade) => cards.grade(grade));
  ipcMain.handle("study:cardsMake", async (event, payload) => makeCards(payload));
  ipcMain.handle("study:cardsDelete", async (event, at) => {
    const gone = context?.memory ? context.memory.remove("card", Number(at) || 0) : false;
    return { ok: gone, cards: cards.list() };
  });
}

// Cards from material he already has: a page of a PDF, a note, a file. With a
// model to ask, the model writes them, because it reads the material better
// than a rule can. Without one, a line like "Term - meaning" is a card, and the
// words answer for themselves. When both come back empty the model is asked
// exactly once more with the same words: a model can answer differently on a
// second try, and one re-sample is worth the call. It is one retry, never a
// loop, and the answer is taken as it comes.
async function makeCards(payload = {}) {
  const text = String(payload.text || "").trim();
  const name = String(payload.name || "").trim();
  if (!text) return { ok: false, reason: "There are no words there to make cards from." };
  if (!context || !context.memory) return { ok: false, reason: "The memory folder is not open." };
  const viaApp = async () => {
    try {
      const answer = await knowledge.run(
        { action: "cards", op: "make", text, name },
        {
          memory: context.memory,
          index: context.index || null,
          tokens: context.tokens || null,
          folder: context.folder || app.getPath("downloads"),
          ask: context.ask || null,
          notify: context.notify || (() => {}),
        },
      );
      return {
        made: Array.isArray(answer.cards) ? answer.cards.length : 0,
        line: answer.result,
      };
    } catch (error) {
      return { made: 0, line: error.message };
    }
  };
  const fromLines = () => {
    const parsed = cardsCore.parse(text, { limit: 40 });
    for (const card of parsed)
      context.memory.add("card", { front: card.front, back: card.back, source: name || "Cards" });
    return parsed.length;
  };

  let made = 0;
  let line = "";
  const asked = typeof context.ask === "function" ? await viaApp() : { made: 0, line: "" };
  made = asked.made;
  line = asked.line;
  if (!made) {
    made = fromLines();
    if (made) line = "Made " + made + " cards from the words themselves.";
  }
  if (!made) {
    const second = await viaApp();
    made = second.made;
    line = second.line;
  }
  if (!made)
    return {
      ok: false,
      reason:
        "I could not find anything to ask in those words. A line like \"Term - meaning\" or \"Q: … A: …\" works.",
    };
  cards.open({ store: context.memory });
  await cards.show();
  return { ok: true, result: line, cards: cards.list(), made };
}

async function readerAction(step) {
  const op = step.op || "open";
  if (op === "open" || op === "read") {
    const file = String(step.text || "").trim();
    if (!file) throw Error("Which PDF should I open?");
    const opened = reader.load(file);
    await reader.show();
    const name = path.basename(opened.file);
    return {
      result:
        (opened.scanned || opened.damaged
          ? "Opened " +
            name +
            ", " +
            opened.pages +
            (opened.pages === 1 ? " page. " : " pages. ") +
            opened.reason
          : "Opened " + name + ", " + opened.pages + (opened.pages === 1 ? " page." : " pages.")) +
        (opened.damaged && !opened.scanned ? " Treat it with care." : ""),
      file: opened.file,
      pages: opened.pages,
      scanned: opened.scanned,
      damaged: Boolean(opened.damaged),
    };
  }
  if (op === "close") {
    reader.close();
    return { result: "Closed the reader." };
  }
  if (!reader.ready()) throw Error("The reader is not open. Say which PDF to open first.");
  if (op === "controls") {
    const list = await reader.controls();
    return {
      result: "The reader has " + list.length + " controls: " + list.slice(0, 24).map((item) => item.act).join(", ") + ".",
      controls: list,
    };
  }
  if (op === "press") {
    const answer = await reader.apply({ ...step, act: step.text });
    if (!answer || answer.ok === false)
      throw Error((answer && answer.reason) || "That control did not do anything.");
    return { result: one((answer && answer.reason) || "Done."), answer };
  }
  if (op === "page") {
    const number = Number(step.number ?? step.count) || 1;
    const answer = await reader.apply({ act: "page", number });
    return { result: "Page " + answer.page + " of " + answer.pages + "." };
  }
  if (op === "next" || op === "prev") {
    const answer = await reader.apply({ act: op });
    return { result: "Page " + answer.page + " of " + reader.book().pageCount + "." };
  }
  if (op === "find") {
    const query = String(step.text || "").trim();
    if (!query) throw Error("What should I look for in this PDF?");
    const hits = reader.find(query);
    if (!hits.length) return { result: "That word is not in this PDF." };
    const pages = [...new Set(hits.map((hit) => hit.page))].slice(0, 10);
    await reader.apply({ act: "find", text: query });
    return {
      result:
        hits.length + " times, on " + (pages.length === 1 ? "page " : "pages ") + pages.join(", ") + ".",
      hits: hits.length,
      pages,
    };
  }
  if (op === "cards") {
    const page = reader.page((await reader.state()).page);
    if (!page) throw Error("There is no page open to make cards from.");
    if (!page.words) throw Error("That page is a picture, so there are no words to make cards from.");
    const answer = await makeCards({
      text: page.text,
      name: path.basename(reader.book().file || "PDF") + " page " + page.number,
    });
    if (!answer.ok) throw Error(answer.reason);
    return { result: answer.result };
  }
  throw Error("The reader cannot do that: " + op);
}

async function notepadAction(step) {
  const op = step.op || "open";
  const store = context?.memory || null;
  if (!store) throw Error("The notes folder is not open.");
  if (op === "open") {
    notes.open({ store });
    await notes.show();
    const count = notes.list().length;
    return { result: count ? "Opened your notes: " + count + "." : "Opened your notes. There are none yet." };
  }
  if (op === "close") {
    notes.close();
    return { result: "Closed the notes screen." };
  }
  if (op === "new" || op === "edit") {
    const text = String(step.text || "");
    if (!text.trim()) throw Error("What should the note say?");
    if (op === "edit") {
      const wanted = String(step.name || "").trim();
      if (!wanted) throw Error("Which note should I change?");
      const found = notesCore.search(store.list("note", { limit: 500 }), wanted)[0];
      if (!found) return { result: "I could not find a note called \"" + wanted + "\"." };
      // The note keeps its own title. The words are what changed, and the name
      // he searched by is often only part of it: "change my shopping note" used
      // to retitle "Shopping list" to "shopping".
      const saved = await notes.save({ at: found.at, title: found.title, text });
      if (!saved.ok) throw Error(saved.reason);
      if (notes.ready()) {
        await notes.apply({ act: "load", notes: notes.list(), query: "" });
        await notes.apply({ act: "open", at: saved.at });
      }
      return { result: "Changed the note: " + saved.title + "." };
    }
    const saved = await notes.save({ title: step.name || "", text });
    if (!saved.ok) throw Error(saved.reason);
    if (notes.ready()) {
      await notes.apply({ act: "load", notes: notes.list(), query: "" });
      await notes.apply({ act: "open", at: saved.at });
    }
    return { result: "Saved the note: " + saved.title + ".", at: saved.at };
  }
  if (op === "list" || op === "find") {
    const query = op === "find" ? String(step.text || "").trim() : "";
    if (op === "find" && !query) throw Error("What should I look for in the notes?");
    const found = notes.list(query);
    if (!found.length)
      return { result: query ? "No note has \"" + query + "\" in it." : "There are no notes yet." };
    if (notes.ready()) await notes.apply({ act: "load", notes: found, query });
    const lines = found.slice(0, 8).map((item, index) => index + 1 + ". " + item.title);
    return {
      result: found.length + (found.length === 1 ? " note" : " notes") + ":\n" + lines.join("\n"),
      notes: found.map((item) => ({ at: item.at, title: item.title, day: item.day })),
    };
  }
  if (op === "delete") {
    const wanted = String(step.text || "").trim();
    if (!wanted) throw Error("Which note should I delete?");
    const found = notesCore.search(store.list("note", { limit: 500 }), wanted)[0];
    if (!found) return { result: "I could not find a note called \"" + wanted + "\"." };
    const gone = notes.remove(found.at);
    if (!gone.ok) throw Error(gone.reason);
    if (notes.ready()) await notes.apply({ act: "load", notes: notes.list(), query: "" });
    return { result: "Deleted the note: " + found.title + "." };
  }
  if (op === "controls") {
    if (!notes.ready()) throw Error("The notes screen is not open.");
    const list = await notes.controls();
    return {
      result: "The notes screen has " + list.length + " controls: " + list.slice(0, 24).map((item) => item.act).join(", ") + ".",
      controls: list,
    };
  }
  if (op === "press") {
    if (!notes.ready()) throw Error("The notes screen is not open.");
    const answer = await notes.apply({ ...step, act: step.text });
    if (!answer || answer.ok === false)
      throw Error((answer && answer.reason) || "That control did not do anything.");
    return { result: one((answer && answer.reason) || "Done."), answer };
  }
  throw Error("The notes screen cannot do that: " + op);
}

async function flashcardsAction(step) {
  const op = step.op || "open";
  const store = context?.memory || null;
  if (!store) throw Error("The memory folder is not open.");
  if (op === "open") {
    cards.open({ store });
    await cards.show();
    const list = cards.list();
    const decks = cardsCore.decks(list);
    return {
      result: list.length
        ? "Opened your cards: " + list.length + " in " + decks.length + (decks.length === 1 ? " deck." : " decks.")
        : "Opened your cards. There are none yet.",
      cards: list.length,
    };
  }
  if (op === "close") {
    cards.close();
    return { result: "Closed the cards screen." };
  }
  if (op === "make") {
    const text = String(step.text || "").trim();
    if (!text) throw Error("What should the cards be made from?");
    const answer = await makeCards({ text, name: step.name || "Cards" });
    if (!answer.ok) throw Error(answer.reason);
    return { result: answer.result, made: answer.made };
  }
  if (!cards.ready()) throw Error("The cards screen is not open. Say to open it first.");
  if (op === "list") {
    const list = cards.list();
    const decks = cardsCore.decks(list);
    if (!list.length) return { result: "There are no cards yet." };
    return {
      result:
        list.length +
        " cards in " +
        decks.length +
        (decks.length === 1 ? " deck: " : " decks: ") +
        decks.map((deck) => deck.name + " (" + deck.cards + ")").join(", ") +
        ".",
      decks,
    };
  }
  if (op === "study") {
    const answer = await cards.apply({ act: "study" });
    if (!answer || answer.ok === false) throw Error((answer && answer.reason) || "There is nothing to study.");
    return { result: answer.total + " cards to go. " + one(answer.showing || ""), ...answer };
  }
  if (op === "reveal") {
    const answer = await cards.apply({ act: "reveal" });
    if (!answer || answer.ok === false) throw Error((answer && answer.reason) || "There is nothing to reveal.");
    return { result: one(answer.answer), answer: one(answer.answer) };
  }
  if (op === "again" || op === "got") {
    const answer = await cards.apply({ act: op });
    if (!answer || answer.ok === false) throw Error((answer && answer.reason) || "That did not work.");
    return {
      result: answer.done
        ? "That is every card: " + answer.right + " right, " + answer.wrong + " to come back to."
        : (op === "got" ? "Right. " : "It comes back. ") + "Next: " + one(answer.showing || ""),
      ...answer,
    };
  }
  if (op === "delete") {
    const at = Number(step.at) || 0;
    if (!at) throw Error("Which card should I delete?");
    const gone = store.remove("card", at);
    if (!gone) throw Error("That card was not there to delete.");
    await cards.apply({ act: "load", cards: cards.list(), history: cards.history() });
    return { result: "Deleted that card." };
  }
  if (op === "controls") {
    const list = await cards.controls();
    return {
      result: "The cards screen has " + list.length + " controls: " + list.slice(0, 24).map((item) => item.act).join(", ") + ".",
      controls: list,
    };
  }
  if (op === "press") {
    const answer = await cards.apply({ ...step, act: step.text });
    if (!answer || answer.ok === false)
      throw Error((answer && answer.reason) || "That control did not do anything.");
    return { result: one((answer && answer.reason) || "Done."), answer };
  }
  throw Error("The cards screen cannot do that: " + op);
}

// The one function the app's action chain calls. It is handed the app's own
// memory, index and downloads folder, so the screens read and write exactly
// what the rest of Shadow does.
async function run(step, given = {}) {
  context = { ...context, ...given };
  wire();
  const action = String(step && step.action ? step.action : "");
  if (!ACTIONS.has(action)) throw Error("I do not know that app.");
  if (!context.memory && (action === "notepad" || action === "flashcards"))
    throw Error("The memory folder is not open.");
  if (action === "reader") return readerAction(step);
  if (action === "notepad") return notepadAction(step);
  return flashcardsAction(step);
}

function close() {
  reader.close();
  notes.close();
  cards.close();
}

module.exports = { run, ACTIONS, OPS, close, makeCards };
