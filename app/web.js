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
  // An IPv4 address written the way IPv6 carries it.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host);
  const address = mapped ? mapped[1] : host;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (host === "::1" || host === "::") return true;
  if (/^f[cd][0-9a-f]{2}:/.test(host)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(host)) return true;
  return false;
}

async function request(url, { fetchImpl = fetch, signal } = {}) {
  const stop = signal || AbortSignal.timeout(TIMEOUT);
  const response = await fetchImpl(url, {
    redirect: "follow",
    signal: stop,
    headers: {
      "User-Agent": AGENT,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "en-IN,en;q=0.9,hi;q=0.8",
    },
  });
  if (!response.ok) throw Error("That page answered " + response.status + ".");
  return await response.text();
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
