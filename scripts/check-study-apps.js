// Runs the reader, the notes screen and the cards screen in the real app,
// drives them by name the way Shadow does, and photographs each one.
// Run: xvfb-run -a node_modules/.bin/electron scripts/check-study-apps.js
const { app } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

app.commandLine.appendSwitch("no-sandbox");
app.disableHardwareAcceleration();

const out = process.env.STUDY_OUT || "/tmp/study-apps";
fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-study-"));
app.setPath("userData", profile);

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Two PDFs to read: one with words on three pages, one that is a scan.
function pdf(pages, { title = "" } = {}) {
  const objects = [];
  const add = (body) => {
    objects.push(body);
    return objects.length;
  };
  const catalog = add("<< /Type /Catalog /Pages 2 0 R >>");
  const pagesAt = add("");
  const pageNumbers = [];
  for (const page of pages) {
    const content = add(
      "<< /Length " + Buffer.byteLength(page, "latin1") + " >>\nstream\n" + page + "\nendstream",
    );
    pageNumbers.push(
      add("<< /Type /Page /Parent " + pagesAt + " 0 R /MediaBox [0 0 595 842] /Contents " + content + " 0 R >>"),
    );
  }
  objects[pagesAt - 1] =
    "<< /Type /Pages /Kids [" + pageNumbers.map((n) => n + " 0 R").join(" ") + "] /Count " + pageNumbers.length + " >>";
  const info = title ? add("<< /Title (" + title + ") >>") : null;
  let text = "%PDF-1.4\n";
  objects.forEach((body, index) => {
    text += index + 1 + " 0 obj\n" + body + "\nendobj\n";
  });
  text += "trailer\n<< /Root " + catalog + " 0 R" + (info ? " /Info " + info + " 0 R" : "") + " >>\n%%EOF\n";
  return Buffer.from(text, "latin1");
}

const line = (text) => "BT /F1 12 Tf 72 720 Td (" + text + ") Tj ET";
const words = [
  line("Newton's first law says a body stays at rest unless a force acts on it."),
  line("The second law says force is mass times acceleration, F = m a."),
  line("The third law says every action has an equal and opposite reaction."),
  line("Momentum - mass times velocity, kept the same when nothing outside pushes."),
  line("Work - force times the distance moved in the direction of the force."),
];

// A page that is a picture of a page: what a scan is. The picture is raw RGB,
// which is what a scanner writes when it is not a JPEG.
function scanned() {
  const width = 300;
  const height = 420;
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 3;
      const edge = x < 18 || y < 18 || x > width - 19 || y > height - 19;
      const ink = y > 60 && y < 300 && x > 40 && x < width - 40 && (y % 26) < 9;
      pixels[at] = edge ? 120 : ink ? 60 : 246;
      pixels[at + 1] = edge ? 120 : ink ? 62 : 244;
      pixels[at + 2] = edge ? 124 : ink ? 70 : 238;
    }
  }
  const objects = [];
  const add = (body) => {
    objects.push(body);
    return objects.length;
  };
  const catalog = add("<< /Type /Catalog /Pages 2 0 R >>");
  const pagesAt = add("");
  const image = add(
    "<< /Type /XObject /Subtype /Image /Width " +
      width +
      " /Height " +
      height +
      " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length " +
      pixels.length +
      " >>\nstream\n" +
      pixels.toString("latin1") +
      "\nendstream",
  );
  const content = add("<< /Length 26 >>\nstream\nq 595 0 0 842 0 0 cm /Im0 Do Q\nendstream");
  const page = add(
    "<< /Type /Page /Parent " +
      pagesAt +
      " 0 R /MediaBox [0 0 595 842] /Contents " +
      content +
      " 0 R /Resources << /XObject << /Im0 " +
      image +
      " 0 R >> >> >>",
  );
  objects[pagesAt - 1] = "<< /Type /Pages /Kids [" + page + " 0 R] /Count 1 >>";
  let text = "%PDF-1.4\n";
  objects.forEach((body, index) => {
    text += index + 1 + " 0 obj\n" + body + "\nendobj\n";
  });
  text += "trailer\n<< /Root " + catalog + " 0 R >>\n%%EOF\n";
  return Buffer.from(text, "latin1");
}

// Every step prints its answer, and a step that reports failure fails the run.
// The audit pass reads these lines to decide the check passed, so a line that
// only carries the label must not be able to stand in for a result.
async function step(label, work) {
  const answer = await work;
  console.log(label + ":", JSON.stringify(answer));
  if (answer && answer.ok === false)
    throw Error(label + " failed: " + JSON.stringify(answer).slice(0, 300));
  return answer;
}

app.whenReady().then(async () => {
  const Memory = require("../app/memory").Memory;
  const study = require("../app/study-apps");
  const reader = require("../app/reader-window");
  const notes = require("../app/notes-window");
  const cards = require("../app/cards-window");
  const memory = new Memory({ root: path.join(profile, "memory") });
  const context = {
    memory,
    index: null,
    tokens: null,
    folder: profile,
    ask: null,
    notify: (line) => console.log("notify:", String(line).slice(0, 120)),
  };
  const book = path.join(profile, "physics.pdf");
  fs.writeFileSync(
    book,
    pdf(
      [
        words[0] + " " + words[1],
        words[3] + " " + words[4],
        line("Q: What is the unit of force?") + " " + line("A: The newton, written N."),
      ],
      { title: "Physics notes" },
    ),
  );
  const scan = path.join(profile, "scan.pdf");
  fs.writeFileSync(scan, scanned());

  try {
    // 1. The reader opens a real PDF and shows its pages.
    await step("open", study.run({ action: "reader", op: "open", text: book }, context));
    await wait(600);
    const controls = await reader.controls();
    console.log("reader controls:", controls.length, controls.map((c) => c.act).join(","));
    await step("page 2", study.run({ action: "reader", op: "page", number: 2 }, context));
    await step("find", study.run({ action: "reader", op: "find", text: "acceleration" }, context));
    await wait(300);
    fs.writeFileSync(path.join(out, "reader.png"), await reader.capture());

    // 2. A scan is refused in one sentence, not read as numbers.
    // A scan is refused on purpose, so this one is printed and not treated as a
    // failure of the run.
    console.log("scan:", JSON.stringify(await study.run({ action: "reader", op: "open", text: scan }, context)));
    await wait(600);
    fs.writeFileSync(path.join(out, "reader-scan.png"), await reader.capture());

    // 3. Notes: write one, find it, open it.
    await step("notes open", study.run({ action: "notepad", op: "open" }, context));
    await step(
      "note new",
      study.run(
        {
          action: "notepad",
          op: "new",
          name: "Physics test on Monday",
          text:
            "Newton's three laws are in chapter 4.\nMomentum questions come from the solved examples.\nAsk sir about the third law diagram.",
        },
        context,
      ),
    );
    await study.run({ action: "notepad", op: "new", name: "Fee reminder", text: "The term fee is due on Friday, pay by UPI." }, context);
    await step("notes find", study.run({ action: "notepad", op: "find", text: "momentum" }, context));
    await wait(400);
    fs.writeFileSync(path.join(out, "notes.png"), await notes.capture());

    // 4. Cards from the page of the PDF, then a study session.
    await step("reader open again", study.run({ action: "reader", op: "open", text: book }, context));
    await wait(400);
    await study.run({ action: "reader", op: "page", number: 2 }, context);
    await step("cards from page", study.run({ action: "reader", op: "cards" }, context));
    await step("study", study.run({ action: "flashcards", op: "study" }, context));
    await step("reveal", study.run({ action: "flashcards", op: "reveal" }, context));
    await wait(300);
    fs.writeFileSync(path.join(out, "cards.png"), await cards.capture());
    await step("got it", study.run({ action: "flashcards", op: "got" }, context));
    // The maker panel: words pasted in, cards out, with no model in the middle.
    await step("maker open", cards.apply({ act: "maker" }));
    await step(
      "made by hand",
      cards.apply({
        act: "makeNow",
        text: "Osmosis - water moving through a membrane. Photosynthesis - light turned into sugar.",
      }),
    );
    await wait(300);
    fs.writeFileSync(path.join(out, "cards-made.png"), await cards.capture());
    console.log("cards state:", JSON.stringify(await cards.state()));
    console.log("notes state:", JSON.stringify(await notes.state()));

    for (const file of fs.readdirSync(out))
      console.log("shot:", file, fs.statSync(path.join(out, file)).size, "bytes");
  } catch (error) {
    console.error("FAILED:", error && error.stack ? error.stack : error);
    process.exitCode = 1;
  } finally {
    study.close();
    setTimeout(() => app.quit(), 400);
  }
});
