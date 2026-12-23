// Looking things up: a search that returns pages to read, and a reader that
// turns a page into text. No key and no account: DuckDuckGo's plain HTML
// endpoint answers a query, and the page itself is fetched the same way a
// browser would.
const { URL } = require("node:url");

const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const TIMEOUT = 15000;
const MAX_PAGE = 60_000;

const ENDPOINTS = {
  html: "https://html.duckduckgo.com/html/",
  lite: "https://lite.duckduckgo.com/lite/",
};

function decode(text) {
  return String(text || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (all, code) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:!?)])/g, "$1")
    .trim();
}

// DuckDuckGo wraps every result in a redirect: the real address is in uddg.
function realLink(href) {
  const raw = String(href || "");
  if (!raw) return "";
  try {
    const url = new URL(raw, "https://duckduckgo.com");
    const target = url.searchParams.get("uddg");
    if (target) return decodeURIComponent(target);
    if (url.hostname.endsWith("duckduckgo.com") && url.pathname.startsWith("/l/"))
      return url.searchParams.get("uddg") || "";
    return url.href;
  } catch {
    return "";
  }
}

// The plain results page: a link with class result__a and a snippet beside it.
function parseResults(html) {
  const out = [];
  const seen = new Set();
  const blocks = [];
  const source = String(html || "");
  const starts = [];
  for (const match of source.matchAll(/<div[^>]*class="([^"]*)"[^>]*>/gi))
    if (match[1].split(/\s+/).includes("result")) starts.push(match.index);
  if (starts.length)
    for (let i = 0; i < starts.length; i++)
      blocks.push(source.slice(starts[i], starts[i + 1] ?? source.length));
  else blocks.push(source);
  for (const block of blocks) {
    const link = /<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(
      block,
    );
    if (!link) continue;
    const url = realLink(link[1]);
    if (!url || seen.has(url)) continue;
    const snippet =
      /<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/i.exec(block) ||
      /<div[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(block);
    seen.add(url);
    out.push({
      title: decode(link[2]),
      url,
      snippet: snippet ? decode(snippet[1]) : "",
    });
  }
  // The lite page is a table: a link in a result-link cell, text in the next.
  if (!out.length) {
    const links = [
      ...String(html || "").matchAll(
        /<a[^>]+class="result-link"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,
      ),
    ];
    for (const [, href, title] of links) {
      const url = realLink(href);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      out.push({ title: decode(title), url, snippet: "" });
    }
  }
  return out;
}

// A page as words: scripts, styles and markup gone, blank lines collapsed.
function toText(html) {
  const withoutHead = String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const body = withoutHead
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|br)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decode(body.replace(/\n{3,}/g, "\n\n"))
    .replace(/ ?\n ?/g, "\n")
    .trim();
}

function titleOf(html) {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html || ""));
  return match ? decode(match[1]) : "";
}

// An IPv4 address in any spelling a resolver accepts: 127.0.0.1, 127.1,
// 2130706433, 0x7f000001, 0177.0.0.1. The old check read only the four-part
// dotted form, so every other spelling walked past it: "http://2130706433/" is
// this computer to the resolver and was a public name to the guard.
function ipv4Of(text) {
  const parts = String(text || "").split(".");
  if (parts.length < 1 || parts.length > 4) return null;
  const values = [];
  for (const part of parts) {
    if (/^0x[0-9a-f]+$/i.test(part)) values.push(parseInt(part.slice(2), 16));
    else if (/^0[0-7]+$/.test(part)) values.push(parseInt(part, 8));
    else if (/^\d+$/.test(part)) values.push(Number(part));
    else return null;
  }
  const last = values.pop();
  if (values.some((value) => value > 255)) return null;
  if (!Number.isFinite(last) || last >= 256 ** (4 - values.length)) return null;
  let number = last;
  values.forEach((value, index) => (number += value * 256 ** (3 - index)));
  if (!Number.isFinite(number)) return null;
  return [
    Math.floor(number / 16777216) % 256,
    Math.floor(number / 65536) % 256,
    Math.floor(number / 256) % 256,
    number % 256,
  ];
}

// The eight groups of an IPv6 address, however it was written: a trailing
// dotted IPv4 becomes two groups, and "::" is filled with zeros.
function ipv6Groups(text) {
  let host = String(text || "").split("%")[0];
  const dotted = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(host);
  if (dotted) {
    const v4 = ipv4Of(dotted[2]);
    if (!v4) return null;
    host =
      dotted[1] +
      ((v4[0] << 8) | v4[1]).toString(16) +
      ":" +
      ((v4[2] << 8) | v4[3]).toString(16);
  }
  const halves = host.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : fill < 0) return null;
  const groups = [...head, ...Array(Math.max(fill, 0)).fill("0"), ...tail];
  const values = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
    values.push(parseInt(group, 16));
  }
  return values.length === 8 ? values : null;
}

function ownIPv4([a, b]) {
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

// This computer, and the network around it: loopback, private ranges, the
// link-local metadata address and IPv6 in its several spellings. A page reader
// that says it will not read the machine's own addresses has to mean it.
function isOwnAddress(hostname) {
  const host = String(hostname || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!host) return false;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (!host.includes(":")) {
    const v4 = ipv4Of(host);
    return v4 ? ownIPv4(v4) : false;
  }
  const groups = ipv6Groups(host);
  if (!groups) return false;
  // An IPv4 address carried inside IPv6, in either notation.
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff)
    return ownIPv4([
      groups[6] >> 8,
      groups[6] & 255,
      groups[7] >> 8,
      groups[7] & 255,
    ]);
  if (groups.slice(0, 7).every((group) => group === 0) && groups[7] <= 1)
    return true; // :: and ::1
  if ((groups[0] & 0xfe00) === 0xfc00) return true; // fc00::/7
  if ((groups[0] & 0xffc0) === 0xfe80) return true; // fe80::/10
  return false;
}

// A page that sends the reader somewhere else is followed by hand, one hop at
// a time, because the check above only ever saw the address it was given: a
// public page that answered "302 Location: http://127.0.0.1/admin" was followed
// straight onto this computer. Each hop is now checked the same way the first
// address was.
const MAX_HOPS = 5;

async function request(url, { fetchImpl = fetch, signal } = {}) {
  const stop = signal || AbortSignal.timeout(TIMEOUT);
  let target = url;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const response = await fetchImpl(target, {
      redirect: "manual",
      signal: stop,
      headers: {
        "User-Agent": AGENT,
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "en-IN,en;q=0.9,hi;q=0.8",
      },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers?.get?.("location");
      if (!location) throw Error("That page answered " + response.status + ".");
      let next;
      try {
        next = new URL(location, target);
      } catch {
        throw Error("That page sent me to an address I cannot read.");
      }
      if (!/^https?:$/.test(next.protocol))
        throw Error("I only read http and https addresses.");
      if (isOwnAddress(next.hostname))
        throw Error("I do not read this computer's own addresses.");
      target = next.href;
      continue;
    }
    if (!response.ok) throw Error("That page answered " + response.status + ".");
    return await response.text();
  }
  throw Error("That page kept sending me somewhere else.");
}

// A query, as pages he can ask about next.
async function search(query, { limit = 6, fetchImpl = fetch, signal } = {}) {
  const asked = String(query || "").trim();
  if (!asked) throw Error("Say what to look for.");
  const body = new URLSearchParams({ q: asked, kl: "in-en" });
  // Each attempt gets its own deadline. One signal shared by both meant the
  // fallback was already aborted whenever the first attempt timed out, so the
  // second one could never answer.
  const deadline = () => signal || AbortSignal.timeout(TIMEOUT);
  let html = "";
  try {
    const response = await fetchImpl(ENDPOINTS.html, {
      method: "POST",
      redirect: "follow",
      signal: deadline(),
      headers: {
        "User-Agent": AGENT,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "text/html",
      },
      body: body.toString(),
    });
    if (response.ok) html = await response.text();
  } catch {
    html = "";
  }
  let results = parseResults(html);
  if (!results.length) {
    try {
      const lite = await fetchImpl(ENDPOINTS.lite + "?" + body.toString(), {
        redirect: "follow",
        signal: deadline(),
        headers: { "User-Agent": AGENT, Accept: "text/html" },
      });
      if (lite.ok) results = parseResults(await lite.text());
    } catch {
      results = [];
    }
  }
  if (!results.length)
    throw Error("The search came back empty. Check the connection and try again.");
  return { query: asked, count: Math.min(results.length, limit), results: results.slice(0, limit) };
}

// One page, as text the model can read and quote.
async function page(url, { maxChars = MAX_PAGE, fetchImpl = fetch, signal } = {}) {
  let parsed;
  try {
    parsed = new URL(String(url || "").trim());
  } catch {
    throw Error("That is not a web address.");
  }
  if (!/^https?:$/.test(parsed.protocol))
    throw Error("I only read http and https addresses.");
  if (isOwnAddress(parsed.hostname))
    throw Error("I do not read this computer's own addresses.");
  const html = await request(parsed.href, { fetchImpl, signal });
  const text = toText(html);
  const clipped = text.length > maxChars ? text.slice(0, maxChars) : text;
  return {
    url: parsed.href,
    title: titleOf(html),
    chars: text.length,
    truncated: text.length > maxChars,
    text: clipped,
  };
}

module.exports = { search, page, parseResults, toText, titleOf, realLink, isOwnAddress, ENDPOINTS };
