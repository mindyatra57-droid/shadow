// The PDF reader's head, with no window in it.
//
// A PDF is indirect objects: a page says where its content stream is, and the
// content stream says which letters go where. This finds the pages in the order
// the file gives them, pulls each page's words out on its own, keeps the
// picture on a page that is a scan, and says plainly when a page has no words
// to read instead of showing numbers as if they were words.
//
// Everything here is a plain function over bytes, so it can be tested without a
// window. The page only draws what this decides.
const pdf = require("./pdf");

const MAX_PAGES = 2000;
const MAX_TEXT = 150_000;
const MAX_IMAGE_BYTES = 24_000_000;

function inflate(bytes) {
  const zlib = require("node:zlib");
  for (const attempt of [
    () => zlib.inflateSync(bytes),
    () => zlib.inflateRawSync(bytes),
    () => zlib.inflateSync(bytes, { finishFlush: zlib.constants.Z_SYNC_FLUSH }),
  ]) {
    try {
      return attempt();
    } catch {}
  }
  return null;
}

// Every indirect object, by number. A stream keeps its dictionary and its raw
// bytes; the bytes are decoded when a page asks for them.
function objects(bytes) {
  const text = bytes.toString("latin1");
  const map = new Map();
  const head = /(\d+)\s+(\d+)\s+obj\b/g;
  let match;
  while ((match = head.exec(text))) {
    const number = Number(match[1]);
    const from = head.lastIndex;
    const end = text.indexOf("endobj", from);
    const stop = end < 0 ? text.length : end;
    const streamAt = text.indexOf("stream", from);
    let dict = "";
    let body = null;
    if (streamAt >= 0 && streamAt < stop) {
      dict = text.slice(from, streamAt);
      let start = streamAt + "stream".length;
      if (text[start] === "\r") start++;
      if (text[start] === "\n") start++;
      let dataEnd = text.indexOf("endstream", start);
      if (dataEnd < 0) dataEnd = stop;
      let cut = dataEnd;
      if (bytes[cut - 1] === 0x0a) cut--;
      if (bytes[cut - 1] === 0x0d) cut--;
      body = bytes.subarray(start, Math.max(start, cut));
    } else dict = text.slice(from, stop);
    if (!map.has(number)) map.set(number, { number, dict, body });
    head.lastIndex = stop + "endobj".length;
  }
  return map;
}

// A stream as it was before it was compressed.
function decoded(object) {
  if (!object || !object.body) return null;
  if (!/\/FlateDecode\b/.test(object.dict)) return object.body;
  return inflate(object.body);
}

function refAfter(dict, key) {
  const found = new RegExp("/" + key + "\\s+(\\d+)\\s+\\d+\\s+R").exec(dict || "");
  return found ? Number(found[1]) : null;
}

function refList(dict, key) {
  const found = new RegExp("/" + key + "\\s*\\[([^\\]]*)\\]").exec(dict || "");
  if (!found) {
    const one = refAfter(dict, key);
    return one === null ? [] : [one];
  }
  return [...found[1].matchAll(/(\d+)\s+\d+\s+R/g)].map((item) => Number(item[1]));
}

// The pages in the order the document reads them: down the page tree, so a
// book's pages come out as the book has them, not as the bytes happen to sit.
function pageOrder(map, bytes) {
  const text = bytes.toString("latin1");
  const root = refAfter(text.slice(Math.max(0, text.lastIndexOf("trailer"))), "Root");
  const pages = [];
  const seen = new Set();
  const walk = (number, depth) => {
    if (depth > 32 || seen.has(number) || pages.length >= MAX_PAGES) return;
    seen.add(number);
    const object = map.get(number);
    if (!object) return;
    if (/\/Type\s*\/Pages\b/.test(object.dict)) {
      for (const kid of refList(object.dict, "Kids")) walk(kid, depth + 1);
      return;
    }
    if (/\/Type\s*\/Page\b/.test(object.dict)) pages.push(number);
  };
  if (root !== null) {
    const catalog = map.get(root);
    const top = catalog ? refAfter(catalog.dict, "Pages") : null;
    if (top !== null) walk(top, 0);
  }
  if (!pages.length) {
    // A damaged trailer still has pages; take them in object order.
    for (const [number, object] of map)
      if (/\/Type\s*\/Page\b/.test(object.dict)) pages.push(number);
    pages.sort((a, b) => a - b);
  }
  return pages.slice(0, MAX_PAGES);
}

function contentsOf(object, map) {
  const bodies = [];
  for (const number of refList(object.dict, "Contents")) {
    const body = decoded(map.get(number));
    if (body) bodies.push(body);
  }
  return bodies;
}

// A font's own table, gathered once for the file: it is the only way to turn a
// font's numbers back into letters.
function cmapOf(map) {
  const table = new Map();
  for (const object of map.values()) {
    const body = decoded(object);
    if (!body) continue;
    const source = body.toString("latin1");
    if (!/beginbfchar|beginbfrange/.test(source)) continue;
    for (const [code, char] of pdf.toUnicode(body)) table.set(code, char);
  }
  return table;
}

function mapText(text, table) {
  if (!table.size || !text) return text;
  const mapped = [...text].map((char) => table.get(char.charCodeAt(0)) ?? char).join("");
  return pdf.readable(mapped) > pdf.readable(text) ? mapped : text;
}

// PNG out of raw samples: the reader can show a scan without a picture library.
const CRC = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

function png(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", require("node:zlib").deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function numberIn(dict, key) {
  const found = new RegExp("/" + key + "\\s+(\\d+)").exec(dict || "");
  return found ? Number(found[1]) : 0;
}

// A dictionary written in place, between << and its matching >>. A page may
// carry its resources this way instead of pointing at them.
function inlineDict(dict, key) {
  const at = new RegExp("/" + key + "\\s*<<").exec(dict || "");
  if (!at) return "";
  let depth = 0;
  let index = at.index + at[0].length - 2;
  const from = index;
  for (; index < dict.length - 1; index++) {
    if (dict[index] === "<" && dict[index + 1] === "<") {
      depth++;
      index++;
      continue;
    }
    if (dict[index] === ">" && dict[index + 1] === ">") {
      depth--;
      index++;
      if (!depth) return dict.slice(from, index + 1);
    }
  }
  return dict.slice(from);
}

// The image objects a page's resources name, however the dictionary is written.
function imageRefs(dict, map) {
  const holder = refAfter(dict, "XObject");
  const source = holder !== null && map.get(holder) ? map.get(holder).dict : inlineDict(dict, "XObject");
  return [...String(source || "").matchAll(/\/\w+\s+(\d+)\s+\d+\s+R/g)].map((item) => Number(item[1]));
}

// The picture on a page, when the page is a picture: a scan is one big image,
// and showing it is honest even though its words cannot be read here.
function pictureOf(object, map) {
  const resources = refAfter(object.dict, "Resources");
  const dict = resources !== null && map.get(resources) ? map.get(resources).dict : object.dict;
  let best = null;
  for (const number of imageRefs(dict, map)) {
    const image = map.get(number);
    if (!image || !/\/Subtype\s*\/Image\b/.test(image.dict)) continue;
    const width = numberIn(image.dict, "Width");
    const height = numberIn(image.dict, "Height");
    if (!width || !height) continue;
    if (best && best.width * best.height >= width * height) continue;
    if (/\/DCTDecode\b/.test(image.dict) && image.body && image.body.length < MAX_IMAGE_BYTES) {
      best = {
        width,
        height,
        mime: "image/jpeg",
        data: image.body.toString("base64"),
      };
      continue;
    }
    const samples = decoded(image);
    if (!samples || numberIn(image.dict, "BitsPerComponent") !== 8) continue;
    const space = /\/ColorSpace\s*\/(\w+)/.exec(image.dict)?.[1] || "DeviceRGB";
    const channels = space === "DeviceGray" ? 1 : space === "DeviceCMYK" ? 4 : 3;
    if (samples.length < width * height * channels) continue;
    const rgb = Buffer.alloc(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      const at = i * channels;
      if (channels === 1) {
        rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = samples[at];
      } else if (channels === 4) {
        const k = 255 - samples[at + 3];
        rgb[i * 3] = Math.round(((255 - samples[at]) * k) / 255);
        rgb[i * 3 + 1] = Math.round(((255 - samples[at + 1]) * k) / 255);
        rgb[i * 3 + 2] = Math.round(((255 - samples[at + 2]) * k) / 255);
      } else {
        rgb[i * 3] = samples[at];
        rgb[i * 3 + 1] = samples[at + 1];
        rgb[i * 3 + 2] = samples[at + 2];
      }
    }
    best = { width, height, mime: "image/png", data: png(width, height, rgb).toString("base64") };
  }
  return best;
}

// The words of one content stream, with the line breaks the page itself has.
// A PDF does not write lines: it moves the pen and shows words there. A move
// down the page is a new line, and a move across is a space, so the page reads
// like the page instead of one long run.
function linesFromContent(content) {
  const source = content.toString("latin1");
  const lines = [];
  let line = "";
  let lastY = null;
  let lastX = null;
  const gap = () => {
    if (line && !line.endsWith(" ")) line += " ";
  };
  const flush = () => {
    const clean = line.replace(/\s+/g, " ").trim();
    if (clean) lines.push(clean);
    line = "";
  };
  const pattern =
    /(-?[\d.]+)\s+(-?[\d.]+)\s+T[dD]|(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+Tm|(T\*)|\[((?:[^\]\\]|\\.)*)\]\s*TJ|\(((?:[^()\\]|\\.)*)\)\s*(Tj|'|")/g;
  let match;
  while ((match = pattern.exec(source))) {
    if (match[1] !== undefined) {
      // Td/TD: a step across and down. A step down of a line starts a line; a
      // step across is the gap between two words.
      const dy = Number(match[2]);
      // A move of a line or more is a new line. A small move up or down is a
      // raised letter or a subscript on the same line, not a new one.
      if (Math.abs(dy) > 6) flush();
      else if (Math.abs(Number(match[1])) > 1) gap();
      continue;
    }
    if (match[3] !== undefined) {
      // Tm: the pen is placed at x = e, y = f. A new y is a new line, and a
      // jump across on the same line is a space.
      const x = Number(match[7]);
      const y = Number(match[8]);
      if (lastY !== null && Math.abs(y - lastY) > 6) flush();
      else if (lastX !== null && Math.abs(x - lastX) > 1) gap();
      lastX = x;
      lastY = y;
      continue;
    }
    if (match[9]) {
      flush();
      continue;
    }
    if (match[10] !== undefined) {
      // A TJ array: strings with kerning numbers between them. A wide negative
      // number is the gap between two words.
      for (const part of match[10].matchAll(/\(((?:[^()\\]|\\.)*)\)|(-?\d+(?:\.\d+)?)/g)) {
        if (part[2] !== undefined) {
          if (Number(part[2]) <= -100) line += " ";
          continue;
        }
        line += unescapePdf(part[1]);
      }
      continue;
    }
    if (match[11] !== undefined) {
      if (match[12] === "'" || match[12] === '"') flush();
      line += unescapePdf(match[11]);
    }
  }
  flush();
  return lines;
}

function tidy(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    // A run of words with no space after a full stop is two sentences joined
    // by the font's own layout, not by the writing.
    .replace(/([.!?:;])(?=[A-Z\u0900-\u097F])/g, "$1 ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .trim();
}

function words(text) {
  return (String(text || "").match(/[\p{L}\p{N}]+/gu) || []).length;
}

// How much of what came out is actually letters. A font with no table gives
// symbols and numbers, which looks like text to a length check and is not.
function letterShare(text) {
  const solid = String(text || "").replace(/\s+/g, "");
  if (!solid) return 0;
  const letters = (solid.match(/\p{L}/gu) || []).length;
  return letters / solid.length;
}

// One page: its words, and its picture when the page is a scan.
function pageOf(number, index, map, table) {
  const object = map.get(number);
  const bodies = contentsOf(object, map);
  const lines = bodies.flatMap((body) => linesFromContent(body));
  // A file whose lines came out empty still has words in the old way.
  const text = lines.length
    ? lines.map((one) => tidy(mapText(one, table))).filter(Boolean).join("\n")
    : tidy(mapText(bodies.map((body) => pdf.textFromContent(body).text).join(" "), table));
  return {
    number: index + 1,
    text,
    chars: text.length,
    words: words(text),
    readable: pdf.readable(text),
    plain: letterShare(text),
    picture: text.length < 40 ? pictureOf(object, map) : null,
  };
}

function titleOf(map, bytes) {
  const text = bytes.toString("latin1");
  const info = refAfter(text.slice(Math.max(0, text.lastIndexOf("trailer"))), "Info");
  const object = info === null ? null : map.get(info);
  if (!object) return "";
  const found = /\/Title\s*(?:\(([^)]*)\)|<([0-9A-Fa-f]+)>)/.exec(object.dict);
  if (!found) return "";
  if (found[2]) return tidy(decodeHex(found[2]));
  return tidy(decodeText(Buffer.from(unescapePdf(found[1]), "latin1")));
}

function decodeHex(hex) {
  // A hex string is bytes, not characters. An odd nibble at the end is damage,
  // and decoding two bytes at a time read a plain title as unrelated letters.
  const clean = String(hex || "").replace(/[^0-9A-Fa-f]/g, "");
  return decodeText(
    Buffer.from(clean.slice(0, clean.length - (clean.length % 2)), "hex"),
  );
}

// A PDF text string is either UTF-16 with a byte-order mark in front of it, or
// bytes in the file's own encoding. Nothing here may throw: a title is a title,
// and a damaged one must not fail the whole document.
function decodeText(bytes) {
  const text = bytes || Buffer.alloc(0);
  if (text.length >= 2 && text[0] === 0xfe && text[1] === 0xff) {
    const body = text.subarray(2);
    return body
      .subarray(0, body.length - (body.length % 2))
      .swap16()
      .toString("utf16le");
  }
  return text.toString("latin1");
}

function unescapePdf(text) {
  return String(text || "").replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (all, code) => {
    if (/^[0-7]+$/.test(code)) return String.fromCharCode(parseInt(code, 8));
    return { n: "\n", r: "", t: " ", b: "", f: "", "(": "(", ")": ")", "\\": "\\" }[code] ?? code;
  });
}

// The sentence a person gets instead of a page of numbers. One sentence, plain,
// and it says what can still be done.
const PICTURES_ONLY =
  "This PDF has no words in it that I can read. Its pages are pictures, or its font carries no table, so I can show you the pages but cannot search or read them out.";

// A file that stops in the middle is not a whole document, and reading it as
// one is worse than saying so: half a chapter can look like the whole thing.
const INCOMPLETE =
  "This PDF is not complete: the file ends before the document does. I can show the pages that survived, but some are missing and nothing should be trusted from it.";

function complete(bytes) {
  const tail = bytes.subarray(Math.max(0, bytes.length - 4096)).toString("latin1");
  return tail.includes("%%EOF");
}

function open(bytes, { maxText = MAX_TEXT } = {}) {
  const map = objects(bytes);
  const order = pageOrder(map, bytes);
  const table = cmapOf(map);
  const pages = order.map((number, index) => pageOf(number, index, map, table));
  let used = 0;
  for (const page of pages) {
    if (used >= maxText) {
      page.text = "";
      continue;
    }
    page.text = page.text.slice(0, maxText - used);
    used += page.text.length;
  }
  const withWords = pages.filter(
    (page) => page.words >= 8 && page.readable >= 0.5 && page.plain >= 0.55,
  );
  const scanned = pages.length > 0 && withWords.length === 0;
  const whole = complete(bytes);
  return {
    title: titleOf(map, bytes),
    pageCount: pages.length,
    pages,
    scanned,
    damaged: !whole,
    words: pages.reduce((total, page) => total + page.words, 0),
    // A file that stops in the middle says so first: half a document read as a
    // whole one is worse than a document that cannot be read at all.
    reason: whole ? (scanned ? PICTURES_ONLY : "") : scanned ? INCOMPLETE + " " + PICTURES_ONLY : INCOMPLETE,
  };
}

function read(file, options = {}) {
  const fs = require("node:fs");
  const bytes = fs.readFileSync(file);
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-")
    throw Error("That file is not a PDF.");
  const book = open(bytes, options);
  if (!book.pageCount) throw Error("This PDF has no pages in it that I can find.");
  book.file = file;
  return book;
}

// Words are wrapped into paragraphs for reading: a page gives lines, and a
// line that stops short is where a paragraph ends.
function paragraphs(text, { size = 520 } = {}) {
  const lines = String(text || "")
    .split("\n")
    .map((line) => tidy(line))
    .filter(Boolean);
  const blocks = [];
  let block = "";
  for (const line of lines) {
    const parts = line.length > size * 1.4 ? line.match(/[^.!?]+[.!?]*\s*/g) || [line] : [line];
    for (const part of parts) {
      const clean = part.trim();
      if (!clean) continue;
      if (block && block.length + clean.length + 1 > size) {
        blocks.push(block);
        block = "";
      }
      block = block ? block + " " + clean : clean;
    }
    if (line.length < 55 && block) {
      blocks.push(block);
      block = "";
    }
  }
  if (block) blocks.push(block);
  return blocks;
}

// Where the words are. A hit carries enough around it to read in place.
function search(pages, query, { limit = 50 } = {}) {
  const wanted = String(query || "").trim().toLowerCase();
  if (!wanted) return [];
  const hits = [];
  for (const page of pages || []) {
    const text = String(page.text || "");
    const lower = text.toLowerCase();
    let at = lower.indexOf(wanted);
    while (at >= 0 && hits.length < limit) {
      hits.push({
        page: page.number,
        before: text.slice(Math.max(0, at - 42), at),
        match: text.slice(at, at + wanted.length),
        after: text.slice(at + wanted.length, at + wanted.length + 42),
      });
      at = lower.indexOf(wanted, at + wanted.length);
    }
    if (hits.length >= limit) break;
  }
  return hits;
}

// Turning a page: what the arrows do.
function turn(current, step, pageCount) {
  const from = Math.max(1, Math.min(pageCount || 1, Number(current) || 1));
  const next = from + (Number(step) || 0);
  return Math.max(1, Math.min(pageCount || 1, next));
}

function pageAt(pages, number) {
  return (pages || []).find((page) => page.number === Number(number)) || null;
}

module.exports = {
  open,
  read,
  objects,
  pageOrder,
  paragraphs,
  search,
  turn,
  pageAt,
  pictureOf,
  png,
  PICTURES_ONLY,
  INCOMPLETE,
  MAX_PAGES,
};
