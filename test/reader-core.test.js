const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("node:zlib");

const reader = require("../app/reader-core");

// A PDF is written here by hand, object by object, so the test knows exactly
// what is on each page. No xref: the reader finds objects by their own header,
// which is what a damaged file needs too.
function build(pages, { title = "", hexTitle = "" } = {}) {
  const objects = [];
  const add = (body) => {
    objects.push(body);
    return objects.length;
  };
  const catalog = add("<< /Type /Catalog /Pages 2 0 R >>");
  const pagesAt = add(""); // filled below
  const pageNumbers = [];
  const contentNumbers = [];
  for (const page of pages) {
    const stream = page.content;
    const content = add(
      "<< /Length " + Buffer.byteLength(stream, "latin1") + " >>\nstream\n" + stream + "\nendstream",
    );
    contentNumbers.push(content);
    const resources = page.image
      ? " /Resources << /XObject << /Im0 " + add(page.image) + " 0 R >> >>"
      : "";
    pageNumbers.push(
      add(
        "<< /Type /Page /Parent " +
          pagesAt +
          " 0 R /MediaBox [0 0 595 842] /Contents " +
          content +
          " 0 R" +
          resources +
          " >>",
      ),
    );
  }
  objects[pagesAt - 1] =
    "<< /Type /Pages /Kids [" + pageNumbers.map((n) => n + " 0 R").join(" ") + "] /Count " + pageNumbers.length + " >>";
  const info = title
    ? add("<< /Title (" + title + ") >>")
    : hexTitle
      ? add("<< /Title <" + hexTitle + "> >>")
      : null;
  const head = "%PDF-1.4\n";
  let text = head;
  objects.forEach((body, index) => {
    text += index + 1 + " 0 obj\n" + body + "\nendobj\n";
  });
  text += "trailer\n<< /Root " + catalog + " 0 R" + (info ? " /Info " + info + " 0 R" : "") + " >>\n%%EOF\n";
  return Buffer.from(text, "latin1");
}

const words = (line) => "BT /F1 12 Tf 72 720 Td (" + line + ") Tj ET";

test("each page keeps its own words, in the order the document reads", () => {
  const bytes = build([
    { content: words("Newton's first law says a body stays at rest.") },
    { content: words("The second law links force and acceleration.") },
  ]);
  const book = reader.open(bytes);
  assert.equal(book.pageCount, 2);
  assert.equal(book.scanned, false);
  assert.match(book.pages[0].text, /Newton's first law/);
  assert.match(book.pages[1].text, /second law/);
  assert.doesNotMatch(book.pages[0].text, /second law/);
  assert.equal(book.pages[0].number, 1);
  assert.equal(book.pages[1].number, 2);
});

test("a compressed page reads the same as a plain one", () => {
  const packed = zlib.deflateSync(Buffer.from(words("Photosynthesis needs light and water."), "latin1"));
  const bytes = build([
    {
      content: "",
    },
  ]);
  // Replace the empty page's content with a Flate stream.
  const text = bytes.toString("latin1").replace(
    /<< \/Length 0 >>\nstream\n\nendstream/,
    "<< /Length " + packed.length + " /Filter /FlateDecode >>\nstream\n" + packed.toString("latin1") + "\nendstream",
  );
  const book = reader.open(Buffer.from(text, "latin1"));
  assert.match(book.pages[0].text, /Photosynthesis/);
});

test("a scanned PDF is refused in one sentence, not read as numbers", () => {
  // One page whose only content is a JPEG: exactly what a scan is.
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
  const bytes = build([
    {
      content: "q 595 0 0 842 0 0 cm /Im0 Do Q",
      image:
        "<< /Type /XObject /Subtype /Image /Width 800 /Height 1100 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " +
        jpeg.length +
        " >>\nstream\n" +
        jpeg.toString("latin1") +
        "\nendstream",
    },
  ]);
  const book = reader.open(bytes);
  assert.equal(book.pageCount, 1);
  assert.equal(book.scanned, true);
  assert.equal(book.reason, reader.PICTURES_ONLY);
  assert.equal(book.pages[0].text, "");
  assert.equal(book.pages[0].picture.mime, "image/jpeg");
  assert.equal(Buffer.from(book.pages[0].picture.data, "base64").subarray(0, 2).toString("hex"), "ffd8");
});

test("a raw page picture becomes a PNG the page can show", () => {
  const pixels = Buffer.alloc(2 * 2 * 3, 0x40);
  const bytes = build([
    {
      content: "q 10 0 0 10 0 0 cm /Im0 Do Q",
      image:
        "<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length " +
        pixels.length +
        " >>\nstream\n" +
        pixels.toString("latin1") +
        "\nendstream",
    },
  ]);
  const book = reader.open(bytes);
  assert.equal(book.pages[0].picture.mime, "image/png");
  const png = Buffer.from(book.pages[0].picture.data, "base64");
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), 2);
  assert.equal(png.readUInt32BE(20), 2);
});

test("the title the file carries is the title the reader shows", () => {
  const book = reader.open(build([{ content: words("One page of words about magnets.") }], { title: "Physics notes" }));
  assert.equal(book.title, "Physics notes");
});

test("a search finds every page the words are on", () => {
  const pages = [
    { number: 1, text: "A cell has a nucleus and a wall." },
    { number: 2, text: "The nucleus holds the DNA." },
  ];
  const hits = reader.search(pages, "nucleus");
  assert.equal(hits.length, 2);
  assert.deepEqual(hits.map((hit) => hit.page), [1, 2]);
  assert.equal(hits[0].match, "nucleus");
  assert.deepEqual(reader.search(pages, "  "), []);
  assert.deepEqual(reader.search(pages, "chloroplast"), []);
});

test("turning a page stops at the first and the last", () => {
  assert.equal(reader.turn(1, -1, 10), 1);
  assert.equal(reader.turn(1, 1, 10), 2);
  assert.equal(reader.turn(10, 1, 10), 10);
  assert.equal(reader.turn(4, 0, 10), 4);
  assert.equal(reader.turn(4, 1, 0), 1);
});

test("a page's run of words becomes paragraphs a person can read", () => {
  const text =
    "The first law says a body stays at rest. The second law links force and mass. " +
    "The third law says every action has an equal and opposite reaction. Energy is conserved in every one of them.";
  const blocks = reader.paragraphs(text, { size: 90 });
  assert.ok(blocks.length >= 3);
  assert.match(blocks[0], /^The first law/);
  assert.equal(blocks.join(" "), text);
  assert.deepEqual(reader.paragraphs("   "), []);
});

test("a file that is not a PDF is refused, not opened", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "reader-")), "notes.txt");
  fs.writeFileSync(file, "just words");
  assert.throws(() => reader.read(file), /not a PDF/);
});

test("a PDF that ends in the middle says it is incomplete", () => {
  const reader = require("../app/reader-core");
  const fs = require("node:fs");
  const path = require("node:path");
  const whole = fs.readFileSync(path.join(__dirname, "fixtures", "pages.pdf"));
  const book = reader.open(whole);
  assert.equal(book.damaged, false);
  const half = reader.open(whole.subarray(0, Math.floor(whole.length / 2)));
  assert.equal(half.damaged, true);
  assert.match(half.reason, /not complete/);
});

test("a title written as hex is the words it carries, in either encoding", () => {
  const page = { content: "BT /F1 12 Tf 40 700 Td (One page of words about magnets.) Tj ET" };
  // Plain bytes: reading two at a time used to turn this into unrelated letters.
  assert.equal(
    reader.open(build([page], { hexTitle: Buffer.from("Physics notes", "latin1").toString("hex") })).title,
    "Physics notes",
  );
  // UTF-16 with its byte-order mark, which is what most writers use.
  assert.equal(
    reader.open(build([page], { hexTitle: "feff0050006800790073" })).title,
    "Phys",
  );
  // An odd nibble at the end is damage, not another character.
  assert.equal(
    reader.open(build([page], { hexTitle: "50687973696373f" })).title,
    "Physics",
  );
});
test("a damaged UTF-16 title does not fail the document", () => {
  const page = { content: "BT /F1 12 Tf 40 700 Td (One page of words about magnets.) Tj ET" };
  // A byte-order mark with an odd number of bytes behind it.
  const book = reader.open(build([page], { title: "\xfe\xff\x00A\x00" }));
  assert.equal(book.title, "A");
  assert.equal(book.pageCount, 1);
});
