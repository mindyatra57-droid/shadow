const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const attachments = require("../app/attachments");

function zip(files) {
  // A small stored ZIP, built here so the test owns its bytes.
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, body] of Object.entries(files)) {
    const data = Buffer.from(body);
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(0, 10);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0, 8);
    entry.writeUInt16LE(0, 10);
    entry.writeUInt32LE(0, 12);
    entry.writeUInt32LE(0, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const centralBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBytes, end]);
}

test("a text file he attached is read, with its name and size", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-att-"));
  const file = path.join(dir, "note.txt");
  fs.writeFileSync(file, "hello from a text file");
  const read = await attachments.read(file);
  assert.equal(read.name, "note.txt");
  assert.equal(read.kind, "txt");
  assert.match(read.text, /hello from a text file/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a ZIP is listed and its text read out", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-att-"));
  const file = path.join(dir, "bundle.zip");
  fs.writeFileSync(file, zip({ "readme.md": "# Bundle\nTwo files here.\n", "data.csv": "a,b\n1,2\n" }));
  const read = await attachments.read(file);
  assert.match(read.text, /readme\.md/);
  assert.match(read.text, /data\.csv/);
  assert.match(read.text, /# Bundle/);
  assert.match(read.text, /1,2/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a Word file is opened as the package it is", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-att-"));
  const file = path.join(dir, "letter.docx");
  fs.writeFileSync(
    file,
    zip({
      "word/document.xml":
        '<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Dear Dhairy</w:t></w:r></w:p></w:body></w:document>',
    }),
  );
  const read = await attachments.read(file);
  assert.match(read.text, /Dear Dhairy/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a picture comes back as a picture the model can see", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-att-"));
  const file = path.join(dir, "photo.png");
  fs.writeFileSync(file, Buffer.from("89504e470d0a1a0a0000", "hex"));
  const read = await attachments.read(file);
  assert.match(read.image.dataUrl, /^data:image\/png;base64,/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a file that is not there says so instead of failing the request", async () => {
  const read = await attachments.read("/tmp/definitely-not-here-12345.zip");
  assert.match(read.note, /no file/);
});

test("everything attached becomes one block with the words he said", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-att-"));
  const one = path.join(dir, "a.txt");
  const two = path.join(dir, "b.zip");
  fs.writeFileSync(one, "first");
  fs.writeFileSync(two, zip({ "in.txt": "second" }));
  const gathered = await attachments.gather([one, two]);
  assert.match(gathered.text, /He attached 2 files/);
  assert.match(gathered.text, /a\.txt/);
  assert.match(gathered.text, /second/);
  assert.equal(gathered.files.length, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a damaged zip entry is refused, not thrown", () => {
  const { zipRead } = require("../app/attachments");
  const bytes = Buffer.alloc(80);
  bytes.writeUInt32LE(0x04034b50, 0);
  // The index points past the end of the file, and the name lengths run past it.
  assert.equal(zipRead(bytes, { local: 200, compressed: 10, method: 0 }, 100), null);
  assert.equal(zipRead(bytes, { local: 70, compressed: 10, method: 0 }, 100), null);
});
