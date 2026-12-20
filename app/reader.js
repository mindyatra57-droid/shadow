// Shadow Reader: the PDF reader inside Shadow. A person opens a PDF, turns its
// pages and searches it; Shadow does the same through the named controls this
// page shows, so "open the physics book and go to page 40" is one action and
// never a click at a guess.
//
// The page draws. Everything decided about a PDF's pages, its words and its
// search hits is worked out before it gets here.
const state = {
  name: "",
  title: "",
  pageCount: 0,
  pages: [],
  page: 1,
  fontSize: 17,
  query: "",
  hits: [],
  scanned: false,
  reason: "",
};

const $ = (id) => document.getElementById(id);

function note(text) {
  $("status").textContent = text || "";
}

function current() {
  return state.pages.find((page) => page.number === state.page) || null;
}

function renderPages() {
  const list = $("pages");
  list.replaceChildren();
  if (!state.pages.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No pages yet.";
    list.append(empty);
    return;
  }
  for (const page of state.pages) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "row";
    row.dataset.act = "goto:" + page.number;
    row.setAttribute("aria-pressed", String(page.number === state.page));
    const number = document.createElement("b");
    number.textContent = "Page " + page.number;
    const words = document.createElement("span");
    words.textContent = page.words ? page.text.slice(0, 120) : "A picture of a page";
    row.append(number, words);
    row.onclick = () => window.READER.apply({ act: "page", number: page.number });
    list.append(row);
  }
}

function renderPage() {
  const box = $("page");
  box.replaceChildren();
  const page = current();
  if (!page) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = state.pageCount
      ? "Turn to a page to read it."
      : "Open a PDF to read it here.";
    box.append(empty);
    return;
  }
  if (state.scanned && page.number === 1) {
    const notice = document.createElement("div");
    notice.className = "notice";
    notice.dataset.act = "refusal";
    notice.textContent = state.reason;
    box.append(notice);
  }
  const sheet = document.createElement("div");
  sheet.className = "sheet";
  sheet.style.fontSize = state.fontSize + "px";
  const head = document.createElement("h1");
  head.textContent = (state.title || state.name || "Page") + " · page " + page.number;
  sheet.append(head);
  if (page.picture) {
    const figure = document.createElement("figure");
    const image = document.createElement("img");
    image.alt = "Page " + page.number;
    image.src = "data:" + page.picture.mime + ";base64," + page.picture.data;
    figure.append(image);
    sheet.append(figure);
    if (!page.words) {
      const line = document.createElement("p");
      line.style.color = "#6b6875";
      line.style.fontStyle = "italic";
      line.textContent = "This page is a picture, so the words on it cannot be searched here.";
      sheet.append(line);
    }
  } else if (!page.words) {
    const line = document.createElement("p");
    line.style.color = "#6b6875";
    line.textContent = "This page has no words on it.";
    sheet.append(line);
  }
  for (const block of page.blocks || []) {
    const line = document.createElement("p");
    line.textContent = block;
    sheet.append(line);
  }
  box.append(sheet);
  box.scrollTop = 0;
}

function renderHits() {
  const panel = $("hits");
  panel.replaceChildren();
  $("body").classList.toggle("with-hits", state.hits.length > 0);
  if (!state.hits.length) return;
  const head = document.createElement("div");
  head.className = "head";
  head.textContent = state.hits.length + " for \u201c" + state.query + "\u201d";
  panel.append(head);
  for (const hit of state.hits.slice(0, 60)) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "hit";
    row.dataset.act = "hit:" + hit.page;
    const where = document.createElement("i");
    where.textContent = "Page " + hit.page;
    const words = document.createElement("span");
    words.textContent = String(hit.before || "").replace(/^[^\p{L}\p{N}]+/u, "");
    const found = document.createElement("b");
    found.textContent = hit.match;
    const after = document.createElement("span");
    after.textContent = hit.after;
    row.append(where, words, found, after);
    row.onclick = () => window.READER.apply({ act: "page", number: hit.page });
    panel.append(row);
  }
}

function render() {
  $("name").textContent = state.name || "No PDF open";
  $("count").textContent = state.pageCount ? "Page " + state.page + " of " + state.pageCount : "—";
  $("go").max = String(Math.max(1, state.pageCount));
  if (Number($("go").value) !== state.page) $("go").value = String(state.page);
  $("prev").disabled = state.page <= 1;
  $("next").disabled = state.page >= state.pageCount;
  $("find").value = state.query;
  renderPages();
  renderPage();
  renderHits();
}

// What Shadow calls. Every action is the same one a hand takes.
window.READER = {
  state: () => ({
    name: state.name,
    title: state.title,
    page: state.page,
    pageCount: state.pageCount,
    scanned: state.scanned,
    reason: state.reason,
    query: state.query,
    hits: state.hits.length,
    fontSize: state.fontSize,
    words: current() ? current().words : 0,
  }),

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

  // The book arrives whole: a PDF is read once, by the app, not by this page.
  load(book = {}) {
    state.name = String(book.name || "");
    state.title = String(book.title || "");
    state.pageCount = Number(book.pageCount) || 0;
    state.pages = Array.isArray(book.pages) ? book.pages : [];
    state.scanned = Boolean(book.scanned);
    state.reason = String(book.reason || "");
    state.page = 1;
    state.query = "";
    state.hits = [];
    render();
    return window.READER.state();
  },

  async apply(command = {}) {
    const act = String(command.act || "");
    try {
      if (act === "load") return { ok: true, ...window.READER.load(command.book || {}) };
      if (act === "pick") {
        if (!window.studyBridge) return { ok: false, reason: "Opening a file needs the app window." };
        const answer = await window.studyBridge.pickPdf();
        if (!answer || !answer.ok) return answer && answer.canceled ? { ok: true, canceled: true } : { ok: false, reason: (answer && answer.reason) || "That PDF did not open." };
        note(answer.scanned ? "Opened " + answer.name + ". " + answer.reason : "Opened " + answer.name + ".");
        return { ok: true, ...window.READER.load(answer.book) };
      }
      if (act === "page") {
        const wanted = Math.max(1, Math.min(state.pageCount || 1, Number(command.number) || 1));
        state.page = wanted;
        render();
        return { ok: true, page: state.page, pages: state.pageCount };
      }
      if (act === "next" || act === "prev") {
        const step = act === "next" ? 1 : -1;
        state.page = Math.max(1, Math.min(state.pageCount || 1, state.page + step));
        render();
        return { ok: true, page: state.page };
      }
      if (act === "find") {
        state.query = String(command.text || "").trim();
        if (!state.query) {
          state.hits = [];
          render();
          return { ok: true, hits: 0 };
        }
        if (!window.studyBridge) return { ok: false, reason: "Searching needs the app window." };
        state.hits = await window.studyBridge.readerFind(state.query);
        render();
        return { ok: true, hits: state.hits.length, pages: state.hits.slice(0, 8).map((hit) => hit.page) };
      }
      if (act === "zoomIn" || act === "zoomOut") {
        const step = act === "zoomIn" ? 2 : -2;
        state.fontSize = Math.max(11, Math.min(32, state.fontSize + step));
        render();
        return { ok: true, fontSize: state.fontSize };
      }
      if (act === "cards") {
        const page = current();
        if (!page) return { ok: false, reason: "There is no page open to make cards from." };
        if (!page.words)
          return {
            ok: false,
            reason: "This page is a picture, so there are no words to make cards from.",
          };
        if (!window.studyBridge) return { ok: false, reason: "Making cards needs the app window." };
        const answer = await window.studyBridge.readerCards({
          text: page.text,
          name: (state.title || state.name || "PDF") + " page " + page.number,
        });
        note(answer && answer.result ? answer.result : "");
        return answer;
      }
      if (act === "close") {
        if (window.studyBridge) window.studyBridge.close();
        return { ok: true };
      }
      throw Error("This reader cannot do that: " + act);
    } catch (error) {
      note(error.message);
      return { ok: false, reason: error.message };
    }
  },
};

$("pick").onclick = () => window.READER.apply({ act: "pick" });
$("prev").onclick = () => window.READER.apply({ act: "prev" });
$("next").onclick = () => window.READER.apply({ act: "next" });
$("go").onchange = () => window.READER.apply({ act: "page", number: Number($("go").value) });
$("find").oninput = () => window.READER.apply({ act: "find", text: $("find").value });
render();
