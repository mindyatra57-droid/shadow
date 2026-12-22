const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const pdf = require("../app/pdf");

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "shadow-pdf-"));

function build(content, { compress = false, extra = [] } = {}) {
  const body = compress ? zlib.deflateSync(Buffer.from(content, "latin1")) : Buffer.from(content, "latin1");
  const head = Buffer.from(
    "%PDF-1.4\n" +
      "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n" +
      "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n" +
      "3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj\n" +
      "4 0 obj << /Length " +
      body.length +
      (compress ? " /Filter /FlateDecode" : "") +
      " >>\nstream\n",
    "latin1",
  );
  // Each stream is closed before the next object starts, the way a real PDF is.
  const mid = Buffer.from("\nendstream\nendobj\n", "latin1");
  const tail = Buffer.from("trailer << /Root 1 0 R >>\n%%EOF\n", "latin1");
  return Buffer.concat([head, body, mid, ...extra, tail]);
}

test("plain text in a PDF is read in order", () => {
  const file = path.join(temp(), "lease.pdf");
  fs.writeFileSync(
    file,
    build("BT /F1 12 Tf 72 720 Td (Lease agreement for the shop) Tj ET"),
  );
  return pdf.read(file).then((out) => {
    assert.match(out.text, /Lease agreement for the shop/);
    assert.equal(out.truncated, false);
  });
});

test("a compressed stream is inflated and read", () => {
  const file = path.join(temp(), "notes.pdf");
  fs.writeFileSync(
    file,
    build("BT /F1 12 Tf 72 720 Td [(Periodic) -200 (table) -200 (and) -200 (groups)] TJ ET", {
      compress: true,
    }),
  );
  return pdf.read(file).then((out) => {
    assert.match(out.text, /Periodic table and groups/);
  });
});

test("a font table turns font numbers into letters", () => {
  const cmap =
    "/CIDInit /ProcSet findresource begin\n" +
    "12 dict begin begincmap\n" +
    "1 begincodespacerange <0000> <FFFF> endcodespacerange\n" +
    "1 beginbfrange <0001> <001A> <0041> endbfrange\n" +
    "endcmap end end";
  const content = "BT /F1 12 Tf 72 720 Td (\\001\\002\\003\\004\\005\\006 \\007\\010\\011\\012\\013\\014\\015\\016) Tj ET";
  // A stream holding only the table, before the page content.
  const table = Buffer.from(
    "5 0 obj << /Length " + cmap.length + " >>\nstream\n" + cmap + "\nendstream\nendobj\n",
    "latin1",
  );
  const file = path.join(temp(), "coded.pdf");
  fs.writeFileSync(file, build(content, { extra: [table] }));
  return pdf.read(file).then((out) => {
    assert.match(out.text, /ABCDEF GHIJKLMN/);
  });
});

test("a scanned PDF is refused with a sentence, not with noise", async () => {
  const file = path.join(temp(), "scan.pdf");
  const image = Buffer.from("%PDF-1.4\n1 0 obj << /Length 40 >>\nstream\n" + "\u0001\u0002binary image bytes".repeat(4) + "\nendstream\nendobj\n%%EOF", "latin1");
  fs.writeFileSync(file, image);
  await assert.rejects(() => pdf.read(file), /pictures or a font with no table/);
});

test("a file that is not a PDF is refused as one", async () => {
  const file = path.join(temp(), "not.pdf");
  fs.writeFileSync(file, "hello");
  await assert.rejects(() => pdf.read(file), /not a PDF/);
});

test("a very long PDF comes back capped", async () => {
  const file = path.join(temp(), "long.pdf");
  fs.writeFileSync(
    file,
    build("BT /F1 12 Tf 72 720 Td (lease clause and rent and deposit and notice) Tj ET"),
  );
  const out = await pdf.read(file, { maxChars: 20 });
  assert.equal(out.truncated, true);
  assert.equal(out.text.length, 20);
});

test("words written as hex strings are read, both ways a PDF writes them", () => {
  const pdf = require("../app/pdf");
  const utf16 = Buffer.from(
    "BT <00480065006C006C006F00200057006F0072006C0064> Tj ET",
    "latin1",
  );
  assert.equal(pdf.textFromContent(utf16).text, "Hello World");
  const bytes = Buffer.from("BT <48656C6C6F20576F726C64> Tj ET", "latin1");
  assert.equal(pdf.textFromContent(bytes).text, "Hello World");
  // Inside a TJ array, where the kerning numbers sit beside the strings.
  const array = Buffer.from("BT [<00480065006C006C006F> -120 <0057006F0072006C0064>] TJ ET", "latin1");
  assert.equal(pdf.textFromContent(array).text, "Hello World");
});
