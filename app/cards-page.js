// Shadow Cards: flashcards made from a note or a page, and a study mode that
// asks them back. Shadow drives it by name, so "study my physics cards" starts
// a session and "got it" grades the card that is showing.
//
// The page draws and runs the session. The cards and how each one has gone are
// kept by the app, so a session survives closing the window.
const state = {
  cards: [],
  history: {},
  deck: "All",
  session: null,
  shown: null,
};

const $ = (id) => document.getElementById(id);

function note(text) {
  $("status").textContent = text || "";
}

function decks() {
  const byName = new Map();
  for (const card of state.cards) {
    const name = card.deck || "Cards";
    byName.set(name, (byName.get(name) || 0) + 1);
  }
  return [...byName.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function deckCards() {
  if (state.deck === "All") return state.cards;
  return state.cards.filter((card) => (card.deck || "Cards") === state.deck);
}

function renderDecks() {
  const box = $("decks");
  box.replaceChildren();
  const all = document.createElement("button");
  all.type = "button";
  all.dataset.act = "deck:All";
  all.setAttribute("aria-pressed", String(state.deck === "All"));
  all.append(document.createTextNode("All cards"), Object.assign(document.createElement("span"), { textContent: String(state.cards.length) }));
  all.onclick = () => window.CARDS.apply({ act: "deck", name: "All" });
  box.append(all);
  for (const [name, count] of decks()) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.act = "deck:" + name;
    button.setAttribute("aria-pressed", String(state.deck === name));
    button.append(document.createTextNode(name), Object.assign(document.createElement("span"), { textContent: String(count) }));
    button.onclick = () => window.CARDS.apply({ act: "deck", name });
    box.append(button);
  }
}

function renderList() {
  const list = $("list");
  list.replaceChildren();
  const cards = deckCards();
  if (!cards.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No cards yet. Make them from a note or a page.";
    list.append(empty);
    return;
  }
  for (const card of cards.slice(0, 200)) {
    const row = document.createElement("div");
    row.className = "item";
    const front = document.createElement("b");
    front.textContent = card.front;
    const back = document.createElement("span");
    back.textContent = card.back;
    row.append(front, back);
    list.append(row);
  }
}

function renderStage() {
  const stage = $("stage");
  stage.replaceChildren();
  const card = state.session ? state.shown : deckCards()[0] || null;
  if (!card) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = state.cards.length
      ? "Press Study to be asked these cards."
      : "No cards yet. Make them from a note or a page.";
    stage.append(empty);
    return;
  }
  const box = document.createElement("div");
  box.className = "card" + (state.session && state.session.revealed ? " revealed" : "");
  box.dataset.act = "card";
  const side = document.createElement("div");
  side.className = "side";
  side.textContent = state.session ? "Question" : "Card";
  const front = document.createElement("div");
  front.className = "front";
  front.dataset.brandKeep = "";
  front.textContent = card.front;
  const back = document.createElement("div");
  back.className = "back" + (state.session && !state.session.revealed ? " hidden" : "");
  back.textContent = card.back;
  const deck = document.createElement("div");
  deck.className = "deck";
  deck.textContent = card.deck || "Cards";
  box.append(side, front, back, deck);
  stage.append(box);
}

function render() {
  const progress = state.session
    ? {
        asked: state.session.asked,
        total: state.session.queue.length,
        at: state.session.index,
      }
    : { asked: 0, total: deckCards().length, at: 0 };
  $("count").textContent =
    progress.total + (progress.total === 1 ? " card" : " cards") + (state.session ? " · " + progress.asked + " asked" : "");
  // A width needs a unit: "0" is not a width, so an empty deck used to leave
  // the bar at whatever it showed for the deck before it.
  $("fill").style.width =
    progress.total
      ? Math.round((Math.min(progress.at, progress.total) / progress.total) * 100) + "%"
      : "0%";
  $("reveal").disabled = !state.session || !state.shown || state.session.revealed;
  $("again").disabled = !state.session || !state.shown || !state.session.revealed;
  $("got").disabled = !state.session || !state.shown || !state.session.revealed;
  $("study").textContent = state.session ? "Restart" : "Study";
  renderDecks();
  renderList();
  renderStage();
}

function summary() {
  return {
    cards: state.cards.length,
    deck: state.deck,
    showing: state.shown ? state.shown.front : "",
    revealed: Boolean(state.session && state.session.revealed),
    studying: Boolean(state.session),
    asked: state.session ? state.session.asked : 0,
    right: state.session ? state.session.right : 0,
    wrong: state.session ? state.session.wrong : 0,
    total: state.session ? state.session.queue.length : 0,
  };
}

window.CARDS = {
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

  // The cards and their history, handed over once when the window opens.
  setCards(cards = [], history = {}) {
    state.cards = Array.isArray(cards) ? cards : [];
    state.history = history && typeof history === "object" ? history : {};
    state.session = null;
    state.shown = null;
    render();
    return summary();
  },

  async apply(command = {}) {
    const act = String(command.act || "");
    try {
      if (act === "load") {
        return { ok: true, ...window.CARDS.setCards(command.cards || [], command.history || {}) };
      }
      if (act === "deck") {
        const name = String(command.name || "All");
        state.deck = name === "All" ? "All" : name;
        state.session = null;
        state.shown = null;
        render();
        return { ok: true, deck: state.deck, cards: deckCards().length };
      }
      if (act === "study") {
        const cards = deckCards();
        if (!cards.length) return { ok: false, reason: "There are no cards in this deck to study." };
        state.session = window.CardCore.session(cards, { history: state.history, at: Date.now() });
        state.shown = window.CardCore.current(state.session);
        note(cards.length + " cards to go.");
        render();
        return { ok: true, ...summary() };
      }
      if (act === "reveal") {
        if (!state.session || !state.shown) return { ok: false, reason: "Start studying first." };
        window.CardCore.reveal(state.session);
        render();
        return { ok: true, revealed: true, answer: state.shown.back };
      }
      if (act === "again" || act === "got") {
        if (!state.session || !state.shown) return { ok: false, reason: "Start studying first." };
        if (!state.session.revealed) return { ok: false, reason: "Show the answer first." };
        const right = act === "got";
        const card = state.shown;
        const answer = window.CardCore.grade(state.session, right);
        if (window.studyBridge) {
          state.history = await window.studyBridge.cardsGrade({ at: card.at, right });
        } else {
          state.history = window.CardCore.remember(state.history, card.at, right);
        }
        state.shown = window.CardCore.current(state.session);
        if (!state.shown) note("That is every card. " + state.session.right + " right, " + state.session.wrong + " to come back to.");
        render();
        return { ok: true, ...summary(), done: Boolean(answer.done) };
      }
      if (act === "maker") {
        const panel = document.getElementById("maker");
        const open = !panel.classList.contains("open");
        panel.classList.toggle("open", open);
        if (open) document.getElementById("makeText").focus();
        return { ok: true, open };
      }
      if (act === "makeNow") {
        const box = document.getElementById("makeText");
        if (typeof command.text === "string" && command.text) box.value = command.text;
        const text = box.value;
        if (!text.trim()) return { ok: false, reason: "There are no words to make cards from." };
        return window.CARDS.apply({ act: "make", text, name: "My cards" });
      }
      if (act === "make") {
        if (!window.studyBridge) return { ok: false, reason: "Making cards needs the app window." };
        const answer = await window.studyBridge.cardsMake({ text: command.text || "", name: command.name || "" });
        note(answer && answer.result ? answer.result : "");
        if (answer && answer.cards) {
          state.cards = answer.cards;
          state.deck = "All";
          state.session = null;
          state.shown = null;
          render();
        }
        return answer;
      }
      if (act === "delete") {
        if (!window.studyBridge) return { ok: false, reason: "Deleting needs the app window." };
        const answer = await window.studyBridge.cardsDelete(Number(command.at) || 0);
        if (answer && answer.cards) {
          state.cards = answer.cards;
          state.session = null;
          state.shown = null;
          render();
        }
        return answer || { ok: false };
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

$("study").onclick = () => window.CARDS.apply({ act: "study" });
$("reveal").onclick = () => window.CARDS.apply({ act: "reveal" });
$("again").onclick = () => window.CARDS.apply({ act: "again" });
$("got").onclick = () => window.CARDS.apply({ act: "got" });
$("make").onclick = () => window.CARDS.apply({ act: "maker" });
$("makeNow").onclick = () => window.CARDS.apply({ act: "makeNow" });
render();
