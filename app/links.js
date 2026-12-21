// His own links: the few pages that are his, opened by the name he calls them.
//
// "mera Instagram kholo" has to land on his profile, not on Instagram's home
// page and not on a search result. So the address is stored here, by name, and
// matched before any model is asked anything. The list is his: he can add a
// link, change one, or take one away, and it lives in his own app folder.
const fs = require("node:fs");
const path = require("node:path");

// The links he started with. A clean address, with no tracking parameters: the
// page is the same one, without the tail somebody else's app added.
const DEFAULTS = [
  {
    id: "instagram",
    name: "Instagram",
    words: ["instagram", "insta", "ig"],
    url: "https://www.instagram.com/webdeveloper1108",
  },
  {
    id: "portfolio",
    name: "Portfolio",
    words: ["portfolio", "my website", "my site", "website", "dhairy portfolio"],
    url: "https://dhairy-portfolio.vercel.app/",
  },
];

// Parameters that only track where a link was clicked from.
const TRACKING = /^(?:utm_[a-z]+|fbclid|gclid|igshid|igsh|mc_cid|mc_eid|ref|ref_src|ref_url|si|feature|share_id)$/i;

function clean(url) {
  const text = String(url || "").trim();
  if (!text) return "";
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    return "";
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
  const keep = [...parsed.searchParams.entries()].filter(([key]) => !TRACKING.test(key));
  const query = new URLSearchParams(keep).toString();
  return (
    parsed.origin +
    parsed.pathname.replace(/\/+$/, (slash) => (parsed.pathname === "/" ? "/" : "")) +
    (query ? "?" + query : "") +
    parsed.hash
  );
}

function tidy(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// The words that mean "open it", and the words that mean "look it up" - a
// search for Instagram is not his profile.
const OPENING = /\b(?:open|kholo|khol|kholiye|kholna|khol de|khol do|launch|show|dikhao|jao|go to)\b/;
// He asks in his own words, so the two pages are found by what he means, not by
// one spelling. Anything about him, his work, or who made Shadow is his
// portfolio; anything about Instagram or his profile is his Instagram.
const INSTAGRAM_WORDS =
  /\b(?:instagram|insta|ig)\b|\b(?:meri|my)\s+profile\b|\bprofile\b/;
const PORTFOLIO_WORDS =
  /\b(?:portfolio|website|web\s*site|my site|mera site|my work|mera kaam|mere kaam)\b|\b(?:banane wala|banane wale|banane wali|banaya|kisne banaya|who made you|who built you|who created you|your creator|your developer|tumhara developer|tumhe banaya|tujhe banaya|dhairy vairagi|about me|about you)\b/;
const ASKING = /\b(?:search|find|dhoondo|dhundo|khojo|google|google par|look up)\b/;
const MINE = /\b(?:my|mera|meri|mere|apna|apni)\b/;

class Links {
  constructor({ file, clock = Date.now } = {}) {
    this.file = file;
    this.clock = clock;
    this.cache = null;
  }

  read() {
    if (this.cache) return this.cache;
    let saved = null;
    let removed = [];
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (Array.isArray(data?.links)) saved = data.links;
      if (Array.isArray(data?.removed)) removed = data.removed.map(tidy);
    } catch {}
    this.removed = removed;
    const list = [];
    for (const entry of DEFAULTS)
      if (!removed.includes(entry.id)) list.push({ ...entry, words: [...entry.words] });
    for (const entry of saved || []) {
      const url = clean(entry?.url);
      if (!url) continue;
      const id = tidy(entry.id || entry.name).replace(/ /g, "-") || "link";
      const existing = list.findIndex((item) => item.id === id);
      const next = {
        id,
        name: String(entry.name || entry.id || id).slice(0, 60),
        words: (Array.isArray(entry.words) ? entry.words : [entry.name || id])
          .map(tidy)
          .filter(Boolean)
          .slice(0, 8),
        url,
      };
      if (existing >= 0) list[existing] = next;
      else list.push(next);
    }
    this.cache = list;
    return list;
  }

  write(list, removed = this.removed || []) {
    const kept = list.map((entry) => ({
      id: entry.id,
      name: entry.name,
      words: entry.words,
      url: entry.url,
    }));
    const gone = [...new Set(removed.map(tidy).filter(Boolean))];
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(
      this.file,
      JSON.stringify({ version: 1, links: kept, removed: gone }, null, 1),
      { mode: 0o600 },
    );
    this.cache = null;
    this.removed = gone;
    return kept;
  }

  list() {
    return this.read().map((entry) => ({ ...entry, words: [...entry.words] }));
  }

  add({ name, url, words = [] } = {}) {
    const address = clean(url);
    if (!address) throw Error("That is not a web address I can open.");
    const label = String(name || "").trim().slice(0, 60);
    if (!label) throw Error("A link needs a name to call it by.");
    const id = tidy(label).replace(/ /g, "-") || "link";
    const list = this.read().filter((entry) => entry.id !== id);
    const said = [label, ...words].map(tidy).filter(Boolean);
    list.push({ id, name: label, words: [...new Set(said)].slice(0, 8), url: address });
    this.write(list);
    return { id, name: label, url: address };
  }

  remove(name) {
    const wanted = tidy(name);
    if (!wanted) return false;
    const list = this.read();
    const at = list.findIndex(
      (entry) => entry.id === wanted.replace(/ /g, "-") || tidy(entry.name) === wanted,
    );
    if (at < 0) return false;
    const [gone] = list.splice(at, 1);
    const removed = [...(this.removed || []), gone.id];
    this.write(list, removed);
    return true;
  }

  // What he asked for, or nothing. A search is not a match, and neither is a
  // bare word with no "open" and no "my": "instagram" alone could be either.
  match(text) {
    const said = tidy(text);
    if (!said) return null;
    if (ASKING.test(said)) return null;
    const opening = OPENING.test(said);
    const mine = MINE.test(said);
    // By meaning first. A phrase that fits both pages is his portfolio: he
    // would rather see his work than his profile when the words are unclear.
    const byId = (id) => this.read().find((entry) => entry.id === id) || null;
    if (PORTFOLIO_WORDS.test(said)) {
      const entry = byId("portfolio");
      if (entry) return { entry, url: entry.url };
    }
    if (INSTAGRAM_WORDS.test(said)) {
      const entry = byId("instagram");
      if (entry) return { entry, url: entry.url };
    }
    let best = null;
    for (const entry of this.read()) {
      for (const word of [entry.id, entry.name, ...entry.words].map(tidy)) {
        if (!word) continue;
        if (!said.includes(word)) continue;
        const length = word.length;
        if (!best || length > best.length) best = { entry, word, length };
      }
    }
    if (!best) return null;
    // "open my portfolio" and "mera portfolio kholo" both open it. A bare
    // "portfolio" with neither word is still his own page, so it opens too -
    // but "portfolio kholo" with a search verb in front does not, above.
    if (!opening && !mine && said.split(/\s+/).length > 3) return null;
    return { entry: best.entry, url: best.entry.url };
  }
}

// What to do with a whole request: open one of his links, list them, add one,
// take one away, or nothing at all. The caller only has to carry it out.
function plan(store, text) {
  const said = String(text || "").trim();
  if (!said) return { kind: "none" };
  const add = /^(?:add|save|jodo)\s+(?:my\s+)?link\s+(.+?)\s+(https?:\/\/\S+)$/i.exec(said);
  if (add) return { kind: "add", name: add[1].trim(), url: add[2].trim() };
  const drop = /^(?:remove|delete|forget|hatao)\s+(?:my\s+)?link\s+(.+)$/i.exec(said);
  if (drop) return { kind: "remove", name: drop[1].trim() };
  if (/^(?:my|mere|meri)\s+links(?:\s+(?:dikhao|batao|show|list))?$/i.test(said))
    return { kind: "list" };
  const hit = store.match(said);
  if (hit) return { kind: "open", url: hit.url, name: hit.entry.name };
  return { kind: "none" };
}

// A model's steps, with his own pages put back to their stored address.
//
// Two things go wrong without this: an "open portfolio" step that names a
// program instead of his page, and a web lookup that searches for him or builds
// an address out of his name ("dhairyvairagi.portfolio.com" is not a page). A
// page of his is opened at the address kept for it, and nothing is composed.
function rewrite(store, steps) {
  if (!Array.isArray(steps)) return steps;
  const byId = (id) => {
    try {
      return store.read().find((entry) => entry.id === id) || null;
    } catch {
      return null;
    }
  };
  // Only the two pages, by the words that mean them, with no search veto: a
  // lookup of his portfolio is still his portfolio.
  const page = (text) => {
    const said = tidy(text);
    if (!said) return null;
    if (/\b(?:portfolio|website|web site|my site|mera site)\b/.test(said))
      return byId("portfolio");
    if (/\b(?:instagram|insta)\b/.test(said)) return byId("instagram");
    return null;
  };
  return steps.map((step) => {
    const action = step && step.action;
    if (typeof step?.text !== "string" || !step.text.trim()) return step;
    if (action === "open" || action === "web") {
      const entry = page(step.text);
      if (!entry) {
        if (action !== "open") return step;
        // Any other saved link still opens by the name he calls it.
        try {
          const hit = store.match(step.text);
          return hit ? { ...step, text: hit.entry.name, url: hit.url } : step;
        } catch {
          return step;
        }
      }
      return {
        action: "open",
        text: entry.name,
        url: entry.url,
        effect: step.effect || "none",
      };
    }
    return step;
  });
}

module.exports = { Links, DEFAULTS, clean, tidy, plan, rewrite, TRACKING };
