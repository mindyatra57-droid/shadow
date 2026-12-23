// What Shadow can do with words: look something up, read a page, read a PDF,
// keep a note, make cards from it, plan study, and hold a sign-in token.
//
// Every one of these answers in one sentence he can hear, and says plainly when
// it cannot do the thing instead of returning something that looks like an
// answer. Nothing here talks to the network on its own: web and page reading go
// through ./web, which owns the request.
const path = require("node:path");
const localtime = require("./localtime");
const files = require("./files");
const web = require("./web");
const pdf = require("./pdf");
const curriculum = require("./curriculum");
const brand = require("./brand-data");

const ACTIONS = new Set(["web", "file", "pdf", "note", "cards", "study", "token"]);

function clip(text, size = 400) {
  return String(text || "").replace(/\s+/g, " ").trim().slice(0, size);
}

function listOf(entries, format, limit = 8) {
  return entries
    .slice(0, limit)
    .map((entry, index) => index + 1 + ". " + format(entry))
    .join("\n");
}

function need(step, field, sentence) {
  const value = step[field];
  if (typeof value !== "string" || !value.trim()) throw Error(sentence);
  return value.trim();
}

async function run(step, context = {}) {
  const {
    memory = null,
    index = null,
    tokens = null,
    folder = process.cwd(),
    ask = null,
    notify = () => {},
    signal = null,
  } = context;
  const action = step.action;
  if (!ACTIONS.has(action)) throw Error("I do not know that one.");

  if (action === "web") {
    if (step.op === "read" || step.op === "open") {
      const url = need(step, "text", "Give me the address to read.");
      const page = await web.page(url, { signal: signal || undefined });
      const line =
        (page.title ? page.title + " — " : "") +
        page.url +
        "\n" +
        (page.truncated
          ? page.text.slice(0, 4000) + " … (cut, the page is long)"
          : page.text.slice(0, 4000));
      remember(memory, index, "source", {
        title: page.title || page.url,
        text: page.text,
        url: page.url,
      });
      return { result: "Read " + page.url + ":\n" + line.slice(0, 3000), detail: line };
    }
    if (step.op === "research") {
      // A question, a few pages read, and one file with what each page said and
      // where it came from. No model in the middle: the words are the pages'.
      const topic = need(step, "text", "Say what to research.");
      const found = await web.search(topic, {
        limit: Math.min(Number(step.count) || 6, 8),
        signal: signal || undefined,
      });
      const pages = [];
      for (const hit of found.results.slice(0, Math.min(4, found.results.length))) {
        try {
          const page = await web.page(hit.url, { signal: signal || undefined });
          pages.push({ ...hit, text: page.text, title: page.title || hit.title });
        } catch {
          pages.push({ ...hit, text: "", failed: true });
        }
      }
      const file = path.join(
        folder,
        brand.slug + "-research-" +
          topic.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40) +
          "-" +
          localtime.dayOf() +
          ".md",
      );
      const body = [
        "# " + topic,
        "",
        "Collected " + localtime.dayOf() + " from " + pages.length + " pages.",
        "",
        ...pages.flatMap((page, index) => [
          "## " + (index + 1) + ". " + page.title,
          page.url,
          "",
          page.failed
            ? "_That page did not open._"
            : page.text.slice(0, 1200).replace(/\n{2,}/g, "\n\n"),
          "",
        ]),
        "## Also found",
        "",
        ...found.results.map((hit) => "- " + hit.title + " — " + hit.url),
        "",
      ].join("\n");
      await files.write(file, body);
      remember(memory, index, "source", { title: topic, text: body, url: file });
      return {
        result:
          "Wrote " +
          file +
          " with " +
          pages.filter((page) => !page.failed).length +
          " pages read. Ask me about it, or say \"read " +
          path.basename(file) +
          "\".",
        path: file,
        sources: found.results,
      };
    }
    const query = need(step, "text", "Say what to look up.");
    const found = await web.search(query, {
      limit: Math.min(Number(step.count) || 6, 10),
      signal: signal || undefined,
    });
    const lines = listOf(found.results, (item) => item.title + " — " + item.url);
    remember(memory, index, "source", {
      title: "Search: " + query,
      text: found.results.map((item) => item.title + " " + item.snippet).join("\n"),
      url: "",
    });
    return {
      result: found.count + " pages for \"" + query + "\":\n" + lines,
      sources: found.results,
    };
  }

  if (action === "file") {
    const op = step.op || "list";
    if (op === "list") {
      const out = await files.list(step.text || folder, { limit: Number(step.count) || 60 });
      const lines = listOf(
        out.entries,
        (entry) =>
          (entry.folder ? entry.name + "/" : entry.name) +
          (entry.folder ? "" : " · " + files.human(entry.size)),
        30,
      );
      return {
        result: out.count + " things in " + out.dir + (lines ? ":\n" + lines : "."),
        entries: out.entries,
      };
    }
    if (op === "find") {
      const out = await files.find(step.text || folder, step.name || step.query || "", {
        limit: Number(step.count) || 40,
      });
      return {
        result: out.count
          ? out.count + " found:\n" +
            listOf(out.entries, (entry) => entry.path + " · " + files.human(entry.size), 30)
          : "Nothing matches that under " + out.root + ".",
        entries: out.entries,
      };
    }
    if (op === "read") {
      const out = await files.read(need(step, "text", "Which file should I read?"));
      remember(memory, index, "source", {
        title: path.basename(out.path),
        text: out.text,
        url: out.path,
      });
      return {
        result:
          path.basename(out.path) +
          ", " +
          out.lines +
          " lines" +
          (out.truncated ? ", cut at the first part" : "") +
          ":\n" +
          out.text.slice(0, 3000),
        text: out.text,
      };
    }
    if (op === "write") {
      const file = need(step, "text", "Which file should I write?");
      const body = step.body ?? step.value;
      if (typeof body !== "string")
        throw Error("Tell me what to put in " + path.basename(files.expand(file)) + ".");
      const out = await files.write(file, body, { append: step.append === true });
      return {
        result:
          (out.appended ? "Added to " : "Wrote ") +
          out.path +
          " (" +
          files.human(out.bytes) +
          ").",
        path: out.path,
      };
    }
    if (op === "copy" || op === "move") {
      const out = await files[op](
        need(step, "text", "Which file?"),
        need(step, "to", "Where should it go?"),
      );
      return {
        result:
          (op === "copy" ? "Copied " : "Moved ") +
          out.from +
          " to " +
          out.to +
          (out.folder ? " (the whole folder)." : "."),
        path: out.to,
      };
    }
    if (op === "rename") {
      const out = await files.rename(
        need(step, "text", "Which file?"),
        need(step, "name", "What should it be called?"),
      );
      return {
        result: out.renamed ? "Renamed to " + out.path + "." : "It already has that name.",
        path: out.path,
      };
    }
    if (op === "delete") {
      const out = await files.remove(need(step, "text", "What should I delete?"));
      return {
        result:
          "Deleted " + out.path + (out.folder ? " and everything in it." : "."),
        path: out.path,
        removed: true,
      };
    }
    if (op === "folder") {
      const out = await files.makeFolder(need(step, "text", "Which folder?"));
      return { result: "Made " + out.path + ".", path: out.path };
    }
    throw Error("I can list, find, read, write, copy, move, rename, delete or make a folder.");
  }

  if (action === "pdf") {
    const file = need(step, "text", "Which PDF should I read?");
    const out = await pdf.read(files.expand(file));
    remember(memory, index, "source", {
      title: path.basename(files.expand(file)),
      text: out.text,
      url: files.expand(file),
    });
    return {
      result:
        "Read " +
        path.basename(files.expand(file)) +
        ", " +
        out.chars +
        " characters" +
        (out.truncated ? ", cut at the first part" : "") +
        ":\n" +
        out.text.slice(0, 3000),
      text: out.text,
    };
  }

  if (action === "note") {
    if (!memory) throw Error("Notes need the memory folder, and it is not open.");
    const op = step.op || "list";
    if (op === "add") {
      const text = need(step, "text", "What should the note say?");
      const entry = memory.add("note", {
        title: clip(step.name || step.title || text, 120),
        text,
        tags: Array.isArray(step.tags) ? step.tags.slice(0, 8).map((tag) => clip(tag, 24)) : [],
        source: clip(step.source, 200),
      });
      index?.add("note", String(entry.at), text, { title: clip(step.name || text, 120), at: entry.at });
      index?.save?.();
      return { result: "Noted: " + clip(text, 160), at: entry.at };
    }
    if (op === "delete") {
      const wanted = need(step, "text", "Which note should I delete?");
      const hits = memory.find(wanted, { limit: 1, kinds: ["note"] });
      const hit = hits[0];
      const gone = hit ? memory.remove("note", hit.entry.at) : false;
      if (gone) index?.remove("note", String(hit.entry.at));
      return { result: gone ? "Deleted that note." : "I could not find that note." };
    }
    if (op === "find") {
      const wanted = need(step, "text", "What should I look for in the notes?");
      const hits = memory.find(wanted, { limit: 8, kinds: ["note"] });
      if (hits.length)
        return {
          result:
            hits.length +
            " notes:\n" +
            listOf(hits, (hit) => (hit.entry.title || clip(hit.entry.text, 80)) + " · " + day(hit.entry.at)),
          notes: hits.map((hit) => hit.entry),
        };
      // No word matched: ask the index, which knows families and weights.
      const close = index?.search(wanted, { limit: 5, collection: "note" }) || [];
      if (close.length)
        return {
          result:
            "Nothing with that word. The closest notes:\n" +
            listOf(close, (hit) => hit.title + " · " + day(hit.at)),
          notes: close,
        };
      return { result: "I have no note about \"" + wanted + "\"." };
    }
    const notes = memory.list("note", { limit: Number(step.count) || 20 });
    if (!notes.length) return { result: "There are no notes yet." };
    return {
      result:
        notes.length +
        " notes:\n" +
        listOf(notes, (entry) => (entry.title || clip(entry.text, 80)) + " · " + day(entry.at), 20),
      notes,
    };
  }

  if (action === "cards") {
    if (!memory) throw Error("Cards need the memory folder, and it is not open.");
    if (step.op === "review" || step.op === "list") {
      const cards = memory.list("card", { limit: Number(step.count) || 10 });
      if (!cards.length) return { result: "There are no cards yet." };
      return {
        result:
          cards.length +
          " cards. Ask me one at a time, or say the answer and I will say if it is right:\n" +
          listOf(cards, (card) => card.front + " → " + card.back, 10),
        cards,
      };
    }
    const made = await makeCards(step, { memory, index, files, ask });
    return made;
  }

  if (action === "study") {
    if (!memory) throw Error("Study needs the memory folder, and it is not open.");
    const op = step.op || "syllabus";
    const source = need(step, "text", "Give me the syllabus, a file, or the topic list.");
    const text = await sourceText(source, files);
    const parsed = curriculum.parse(text, { title: step.name || "" });
    if (!parsed.topics.length)
      throw Error("I could not find any topics in that. A list of units or chapters works.");
    memory.add("topic", {
      title: parsed.title,
      text: parsed.topics.map((topic) => topic.name + ": " + topic.items.join("; ")).join("\n"),
      topics: parsed.topics.length,
      items: parsed.items,
    });
    if (op === "plan") {
      const planned = curriculum.plan(parsed, { days: Number(step.days) || 7 });
      const lines = planned.days
        .map(
          (day) =>
            "Day " +
            day.day +
            ": " +
            day.topics.join(", ") +
            (day.items.length ? " — " + day.items.slice(0, 4).join("; ") : ""),
        )
        .join("\n");
      return {
        result:
          parsed.title + " in " + planned.days.length + " days:\n" + lines,
        plan: planned,
      };
    }
    if (op === "quiz") {
      const cards = curriculum.quiz(parsed, { count: Number(step.count) || 10 });
      for (const card of cards)
        memory.add("card", { front: card.front, back: card.back, topic: card.topic, source: card.source });
      return {
        result:
          cards.length +
          " questions from " +
          parsed.title +
          ":\n" +
          listOf(cards, (card) => card.front, 10),
        cards,
      };
    }
    return {
      result:
        parsed.title +
        ": " +
        parsed.topics.length +
        " topics, " +
        parsed.items +
        " items.\n" +
        listOf(parsed.topics, (topic) => topic.name + " (" + topic.items.length + ")", 12),
      curriculum: parsed,
    };
  }

  if (action === "token") {
    if (!tokens) throw Error("The token vault is not open.");
    if (step.op === "remove" || step.op === "delete") {
      const name = need(step, "text", "Which service?");
      return {
        result: tokens.remove(name)
          ? "Forgot the token for " + name + "."
          : "There is no token for " + name + ".",
      };
    }
    const stored = tokens.list();
    if (!stored.length)
      return {
        result: tokens.available
          ? "No tokens are stored. Add one in Settings, under Sign-ins."
          : "This PC's key store is locked, so I am not storing tokens at all.",
      };
    return {
      result:
        stored.length +
        " sign-ins stored:\n" +
        listOf(stored, (item) => item.service + " · " + day(item.at), 20),
      tokens: stored,
    };
  }

  throw Error("I do not know that one.");
}

function day(ms) {
  try {
    return new Date(ms).toISOString().slice(0, 10);
  } catch {
    return "";
  }
}

// A note, a file or a PDF becomes questions and answers. The model writes them
// when there is one; without it, the material answers about itself.
async function makeCards(step, { memory, index, files, ask }) {
  const source = need(step, "text", "What should the cards be from?");
  const count = Math.min(Number(step.count) || 10, 40);
  const text = await sourceText(source, files);
  const title = clip(step.name || source, 120);
  let cards = [];
  if (ask) {
    const answer = await ask(
      "Make " +
        count +
        " flashcards from the text below. One fact per card. Answer only with lines in the form\n" +
        "Q: question\nA: answer\n\n" +
        text.slice(0, 12000),
    );
    cards = parseCards(answer);
  }
  if (!cards.length) {
    const parsed = curriculum.parse(text, { title });
    cards = curriculum.quiz(parsed, { count }).map((card) => ({
      front: card.front,
      back: card.back,
      topic: card.topic,
      source: card.source,
    }));
  }
  if (!cards.length)
    throw Error("I could not make cards from that. A list of lines or a chapter works best.");
  for (const card of cards)
    memory.add("card", {
      front: clip(card.front, 300),
      back: clip(card.back, 200),
      topic: clip(card.topic, 80),
      source: clip(card.source, 300),
    });
  index?.add("card", String(Date.now()) + "-" + cards.length, cards.map((c) => c.front).join(" "), {
    title,
  });
  index?.save?.();
  return {
    result: cards.length + " cards made from " + title + ":\n" + listOf(cards, (card) => card.front, 6),
    cards,
  };
}

function parseCards(answer) {
  const out = [];
  const lines = String(answer || "").split(/\r?\n/);
  let front = "";
  for (const line of lines) {
    const question = /^\s*(?:Q|Question)\s*[:.-]\s*(.+)$/i.exec(line);
    const reply = /^\s*(?:A|Answer)\s*[:.-]\s*(.+)$/i.exec(line);
    if (question) {
      front = question[1].trim();
      continue;
    }
    if (reply && front) {
      out.push({ front, back: reply[1].trim(), topic: "", source: "" });
      front = "";
    }
  }
  return out;
}

// A path, or the words themselves. A path that does not exist is treated as
// text only when it does not look like a path at all, so a typo is not quietly
// turned into a one-line syllabus.
async function sourceText(source, files) {
  const text = String(source || "").trim();
  const looksLikePath =
    /[\\/]/.test(text) || /\.(pdf|txt|md|docx?|rtf|csv)$/i.test(text) || /^[A-Za-z]:/.test(text);
  if (!looksLikePath) return text;
  const file = files.expand(text);
  if (/\.pdf$/i.test(file)) return (await pdf.read(file)).text;
  return (await files.read(file)).text;
}

function remember(memory, index, collection, { title, text, url }) {
  if (!memory) return;
  const entry = memory.add(collection, { title: clip(title, 160), text: clip(text, 4000), url: clip(url, 300) });
  index?.add(collection, String(entry.at), text, { title: clip(title, 160), at: entry.at });
  index?.save?.();
}

module.exports = { run, ACTIONS, parseCards, sourceText };
