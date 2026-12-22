// Reading a PDF's words, here, with nothing installed. A PDF is objects and
// streams: the text of a page lives in a content stream, usually compressed,
// and the letters are numbers in a font. This pulls the streams out, inflates
// them, reads the text operators, and maps the numbers through the font's own
// table when the file carries one.
//
// What it cannot do, and says so instead of guessing: a scanned PDF is pictures
// of words, and a font with no table gives numbers with no meaning. Both are
// refused with a sentence that says what to do instead.
const fs = require("node:fs");
const zlib = require("node:zlib");

const MAX_CHARS = 200_000;

function inflate(bytes) {
  try {
    return zlib.inflateSync(bytes);
  } catch {}
  try {
    return zlib.inflateRawSync(bytes);
  } catch {}
  // A stream that was never compressed, or one cut short.
  try {
    return zlib.inflateSync(bytes, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
  } catch {}
  return null;
}

// Every `stream ... endstream` in the file, with the dictionary before it.
function streams(bytes) {
  const out = [];
  const text = bytes.toString("latin1");
  const pattern = /stream\r?\n/g;
  let match;
  while ((match = pattern.exec(text))) {
    const start = match.index + match[0].length;
    const end = text.indexOf("endstream", start);
    if (end < 0) break;
    const dictStart = text.lastIndexOf("<<", match.index);
    const dict = dictStart >= 0 ? text.slice(dictStart, match.index) : "";
    // The newline before endstream is not part of the data, and a compressed
    // stream will not inflate with it on the end.
    let stop = end;
    if (bytes[stop - 1] === 0x0a) stop--;
    if (bytes[stop - 1] === 0x0d) stop--;
    out.push({ dict, body: bytes.subarray(start, stop), at: match.index });
    // Skip the word itself: "endstream" contains "stream", and starting at it
    // would read the tail of this stream as the next one.
    pattern.lastIndex = end + "endstream".length;
  }
  return out;
}

function isFlate(dict) {
  return /\/FlateDecode/.test(dict || "");
}

// Text shown by a content stream: Tj, TJ and ' show words; Td/TD/T* move on.
// A TJ array holds strings and kerning numbers, so numbers become nothing.
function textFromContent(content) {
  const source = content.toString("latin1");
  const pieces = [];
  // A string is either in parentheses or in angle brackets as hex, and both
  // are common: a font that carries its own table writes its words as hex.
  const show =
    /(?:\[((?:[^\]\\]|\\.)*)\]\s*TJ)|(?:\(((?:[^()\\]|\\.)*)\)\s*(?:Tj|'))|(?:<([0-9A-Fa-f\s]*)>\s*(?:Tj|'))/g;
  let match;
  while ((match = show.exec(source))) {
    if (match[3] !== undefined) {
      pieces.push(hexText(match[3]));
      continue;
    }
    const raw = match[1] !== undefined ? match[1] : match[2];
    if (match[1] !== undefined) {
      // A TJ array: strings in parentheses, kerning in numbers. A wide negative
      // number is the gap between words, and it is the only space there is.
      for (const part of raw.matchAll(
        /\(((?:[^()\\]|\\.)*)\)|(<([0-9A-Fa-f\s]*)>)|(-?\d+(?:\.\d+)?)/g,
      )) {
        if (part[4] !== undefined) {
          if (Number(part[4]) <= -100) pieces.push(" ");
          continue;
        }
        if (part[3] !== undefined) {
          pieces.push(hexText(part[3]));
          continue;
        }
        pieces.push(unescape(part[1]));
      }
    } else pieces.push(unescape(raw));
  }
  // Line breaks are not in the operators; a new text position starts one.
  const lines = source.split(/\bTD\b|\bTd\b|\bT\*\b/).length;
  return { text: pieces.join(""), moves: lines };
}

function unescape(text) {
  return String(text || "")
    .replace(/\\([nrtbf()\\])/g, (all, char) => {
      const map = { n: "\n", r: "\r", t: "\t", b: "", f: "", "(": "(", ")": ")", "\\": "\\" };
      return map[char] ?? char;
    })
    .replace(/\\([0-7]{1,3})/g, (all, octal) => String.fromCharCode(parseInt(octal, 8)));
}

// A font's own table: which number is which letter. bfchar maps one code,
// bfrange maps a run.
function toUnicode(content) {
  const source = content.toString("latin1");
  const map = new Map();
  for (const block of source.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const pair of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g))
      map.set(parseInt(pair[1], 16), utf16(pair[2]));
  for (const block of source.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const run of block[1].matchAll(
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g,
    )) {
      const from = parseInt(run[1], 16);
      const to = parseInt(run[2], 16);
      const base = utf16(run[3]);
      for (let code = from; code <= to && code - from < 512; code++)
        map.set(code, String.fromCodePoint(base.codePointAt(0) + (code - from)));
    }
    // A run that points at an array of destinations.
    for (const run of block[1].matchAll(
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([\s\S]*?)\]/g,
    )) {
      const from = parseInt(run[1], 16);
      const targets = [...run[3].matchAll(/<([0-9A-Fa-f]+)>/g)].map((item) =>
        utf16(item[1]),
      );
      targets.forEach((char, index) => map.set(from + index, char));
    }
  }
  return map;
}

// A hex string in a content stream is either UTF-16BE (most CID fonts) or one
// byte per pair of digits. Which one it is shows in the length.
function hexText(hex) {
  const clean = String(hex || "").replace(/[^0-9A-Fa-f]/g, "");
  if (!clean.length) return "";
  if (clean.length % 4 === 0) return utf16(clean);
  const even = clean.length % 2 ? clean.slice(0, -1) : clean;
  return Buffer.from(even, "hex").toString("latin1");
}

function utf16(hex) {
  const clean = hex.length % 4 === 0 ? hex : hex.padStart(4, "0");
  let out = "";
  for (let i = 0; i < clean.length; i += 4)
    out += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
  return out;
}

// How much of this is letters a person could read. Control characters count
// against it: a page of font numbers is not a page of words.
function readable(text) {
  const raw = String(text || "");
  if (!raw) return 0;
  const good = raw.replace(/[^\p{L}\p{N}\s.,;:!?'"()\-–—/%₹$]/gu, "").length;
  return good / raw.length;
}

// The words of a PDF, page order kept, as well as this can be done without a
// rendering engine.
function extract(bytes, { maxChars = MAX_CHARS } = {}) {
  const all = streams(bytes);
  const content = [];
  let cmap = new Map();
  for (const item of all) {
    const body = isFlate(item.dict) ? inflate(item.body) : item.body;
    if (!body) continue;
    if (/beginbfchar|beginbfrange/.test(body.toString("latin1"))) {
      const found = toUnicode(body);
      for (const [code, char] of found) cmap.set(code, char);
      continue;
    }
    if (/BT[\s\S]*ET/.test(body.toString("latin1"))) content.push(body);
  }
  let text = "";
  let moves = 0;
  for (const body of content) {
    const page = textFromContent(body);
    moves += page.moves;
    text += page.text;
  }
  if (cmap.size) {
    // The text came out as font numbers; the table turns them into letters.
    const mapped = [...text].map((char) => cmap.get(char.charCodeAt(0)) ?? char);
    const joined = mapped.join("");
    if (readable(joined) > readable(text)) text = joined;
  }
  // A PDF has no line breaks of its own here: one space where a word ends is
  // what a reader expects, and a paragraph break every so often.
  const words = text.replace(/\s+/g, " ").trim();
  if (readable(words) < 0.5 || words.replace(/[^\p{L}\p{N}]/gu, "").length < 12)
    throw Error(
      "This PDF's words are pictures or a font with no table, so I cannot read them here. I can open it on screen and read the page instead.",
    );
  const clipped = words.length > maxChars ? words.slice(0, maxChars) : words;
  return { chars: words.length, truncated: words.length > maxChars, text: clipped, moves };
}

async function read(file, options = {}) {
  const bytes = await fs.promises.readFile(file);
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-")
    throw Error("That file is not a PDF.");
  return extract(bytes, options);
}

module.exports = { read, extract, streams, textFromContent, toUnicode, readable, hexText };
