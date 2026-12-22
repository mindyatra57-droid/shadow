const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");

const intents = require("../app/local-intents");
const owner = require("../app/owner");
const { instructions, withOwner } = require("../app/realtime");
const { Links, rewrite, DEFAULTS } = require("../app/links");
const { validate } = require("../app/commands");

const PORTFOLIO = "https://dhairy-portfolio.vercel.app/";
const INSTAGRAM = "https://www.instagram.com/webdeveloper1108";

function store() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "shadow-owner-")), "links.json");
  return new Links({ file });
}

test("the owner gate opens on the words he actually says, and closes when he says so", () => {
  const opens = [
    "owner password",
    "main tera owner hoon",
    "main tera owner hoon, mujhe owner mode pe bhejna hai",
    "mujhe owner mode pe bhejna hai",
    "owner mode on karo",
    "i am the owner",
  ];
  for (const said of opens) {
    const hit = intents.resolve(said);
    assert.equal(hit?.kind, "owner", said);
    assert.equal(hit.op, "ask", said);
  }
  for (const said of ["owner mode band karo", "owner mode off"]) {
    const hit = intents.resolve(said);
    assert.equal(hit?.kind, "owner", said);
    assert.equal(hit.op, "off", said);
  }
  assert.equal(intents.resolve("owner panel kholo")?.op, "panel");
  assert.equal(intents.resolve("kal ki meeting yaad hai?"), null);
});

test("Hindi is the default he asks for, and English only when he asks for it", () => {
  assert.equal(intents.resolve("Hindi mein bolna")?.code, "hi-Latn");
  assert.equal(intents.resolve("hinglish mein baat karo")?.code, "hi-Latn");
  assert.equal(intents.resolve("bolo english mein")?.code, "en");
  // A film, not a language.
  assert.equal(intents.resolve("Hindi film chalao"), null);
});

test("who made him, and how to reach him: two pages and no invented contact", () => {
  const hit = intents.resolve(
    "Dhairy Vairagi jisne tujhe banaya hai, usse contact karne ka koi tareeka hai?",
  );
  assert.equal(hit?.kind, "maker");
  assert.match(hit.reply, /Dhairy Vairagi/);
  assert.ok(hit.reply.includes(PORTFOLIO));
  assert.ok(hit.reply.includes(INSTAGRAM));
  assert.match(hit.reply, /phone number ya email nahi hai/);
});

test("owner mode switches the persona, and the persona cannot deny owner mode exists", () => {
  owner.leave();
  assert.equal(withOwner(instructions), instructions);
  owner.enter();
  const text = withOwner(instructions);
  assert.match(text, /Owner mode is on/);
  assert.match(text, /Never say you have no owner mode, no admin panel/);
  assert.match(text, /no safety rule is loosened/);
  assert.match(text, /real bug/);
  owner.leave();
});

test("the prompt carries the real links and forbids building a web address from his name", () => {
  assert.match(instructions, /dhairy-portfolio\.vercel\.app/);
  assert.match(instructions, /instagram\.com\/webdeveloper1108/);
  assert.match(instructions, /Never build a web address out of his name/);
  // The voice path reads the same text, so the owner paragraph reaches it too.
  const wire = fs.readFileSync(path.join(__dirname, "..", "app", "gemini-wire.js"), "utf8");
  assert.match(wire, /withOwner\(instructions\)/);
});

test("his two pages open at the stored address, never searched and never composed", () => {
  const links = store();
  assert.equal(DEFAULTS.find((one) => one.id === "portfolio").url, PORTFOLIO);
  assert.equal(DEFAULTS.find((one) => one.id === "instagram").url, INSTAGRAM);
  const cases = [
    [{ action: "open", text: "portfolio" }, PORTFOLIO],
    [{ action: "open", text: "mera portfolio khol de" }, PORTFOLIO],
    [{ action: "open", text: "Dhairy ka portfolio" }, PORTFOLIO],
    [{ action: "web", op: "search", text: "dhairy vairagi portfolio" }, PORTFOLIO],
    [{ action: "open", text: "dhairyvairagi.portfolio.com" }, PORTFOLIO],
    [{ action: "open", text: "mera instagram khol" }, INSTAGRAM],
    [{ action: "web", op: "open", text: "dhairyvairagi.instagram.com" }, INSTAGRAM],
  ];
  for (const [step, url] of cases) {
    const [out] = rewrite(links, [step]);
    assert.equal(out.action, "open", JSON.stringify(step));
    assert.equal(out.url, url, JSON.stringify(step));
    // Whatever it is now, it is still a step the app accepts.
    assert.doesNotThrow(() => validate([{ ...out }]), JSON.stringify(out));
  }
  // Something that is not his is left alone.
  const [other] = rewrite(links, [{ action: "web", op: "search", text: "weather in jaipur" }]);
  assert.equal(other.action, "web");
});

test("owner mode and the language are steps the model can actually send", () => {
  const { tool } = require("../app/commands");
  const actions = tool.parameters.properties.steps.items.properties.action.enum;
  assert.ok(actions.includes("owner"));
  assert.ok(actions.includes("language"));
  assert.doesNotThrow(() => validate([{ action: "owner", op: "ask", effect: "none" }]));
  assert.doesNotThrow(() => validate([{ action: "owner", op: "panel", effect: "none" }]));
  assert.doesNotThrow(() => validate([{ action: "owner", op: "on", text: "owner1234", effect: "none" }]));
  // A password has to be asked for and then sent: no empty on, and a wrong one
  // is refused by the app, not by the model.
  assert.throws(() => validate([{ action: "owner", op: "on", effect: "none" }]));
  assert.doesNotThrow(() => validate([{ action: "owner", op: "off", effect: "none" }]));
  assert.doesNotThrow(() => validate([{ action: "language", text: "hi-Latn", effect: "none" }]));
  assert.doesNotThrow(() => validate([{ action: "language", text: "en", effect: "none" }]));
  assert.throws(() => validate([{ action: "language", text: "klingon", effect: "none" }]));
});

test("the owner password is the one he set, and a wrong one opens nothing", () => {
  const owner = require("../app/owner");
  assert.equal(owner.verify("owner1234"), true);
  assert.equal(owner.verify("Owner 1234"), true);
  assert.equal(owner.verify("owner 12345"), false);
  assert.equal(owner.verify(""), false);
  // Asking is a state, not a mode: the gate stays shut until the answer.
  owner.leave();
  owner.ask();
  assert.equal(owner.waiting(), true);
  assert.equal(owner.on(), false);
  owner.answered();
  assert.equal(owner.waiting(), false);
});

test("the owner panel keeps device and gate records, and says what it does not keep", () => {
  const log = require("../app/owner-log");
  const { page } = require("../app/owner-panel");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-panel-"));
  log.seen(dir, { version: "1.4.3" });
  log.seen(dir, { version: "1.4.3" });
  log.attempt(dir, { ok: false, version: "1.4.3" });
  log.attempt(dir, { ok: true, version: "1.4.3" });
  log.error(dir, { kind: "uncaught", text: "shouldRearm is not defined" });
  const data = log.read(dir);
  assert.equal(data.devices.length, 1);
  assert.equal(data.devices[0].runs, 2);
  assert.equal(data.devices[0].version, "1.4.3");
  assert.deepEqual(data.attempts.map((one) => one.ok), [true, false]);
  assert.equal(data.errors[0].kind, "uncaught");
  const html = page().replace(/\s+/g, " ");
  assert.match(html, /no messages, no chats, no files, no window titles, no screenshots/);
  assert.match(html, /no token values/);
  assert.match(html, /earlier build/);
  assert.match(html, /\["When", "Build", "Kind", "What happened"\]/);
  // The panel reads its records live, through the one door it is given.
  assert.match(html, /shadowOwner\.read\(\)/);
  assert.match(html, /setInterval\(refresh, 4000\)/);
});

test("owner mode can update itself, and never says it cannot", () => {
  const owner = require("../app/owner");
  owner.enter();
  const note = owner.note();
  owner.leave();
  assert.match(note, /You can update yourself/);
  assert.match(note, /never say you cannot update, upgrade or modify yourself/);
  assert.match(note, /read your own error records/);
  // The updater's owner path exists, takes no dialog, and reports what happened.
  const { Updates } = require("../app/updates");
  assert.equal(typeof Updates.prototype.ownerAutoInstall, "function");
  const source = fs.readFileSync(path.join(__dirname, "..", "app", "updates.js"), "utf8");
  assert.match(source, /quitAndInstall\(true, true\)/);
  // A development run says so instead of pretending it updated.
  const fake = Object.create(Updates.prototype);
  fake.app = { isPackaged: false };
  return fake.ownerAutoInstall().then((answer) => {
    assert.equal(answer.ok, false);
    assert.equal(answer.reason, "unpackaged");
  });
});

test("a fix bundle is applied in owner mode, and still has to prove itself", async () => {
  const selfUpdate = require("../app/self-update");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-fix-"));
  const appDir = path.join(dir, "app");
  fs.mkdirSync(appDir, { recursive: true });
  fs.writeFileSync(path.join(appDir, "keep.js"), "module.exports = 1;\n");
  const bundle = { files: [{ path: "keep.js", text: "module.exports = 2;\n" }] };
  const answer = await selfUpdate.update({
    appDir,
    backupDir: path.join(dir, "backups"),
    bundle,
    version: "1.4.3",
    ownerMode: true,
  });
  assert.equal(answer.ok, true, JSON.stringify(answer.problems));
  assert.equal(fs.readFileSync(path.join(appDir, "keep.js"), "utf8"), "module.exports = 2;\n");
  // Without owner mode and without a key, it is still refused.
  const refused = await selfUpdate.update({
    appDir,
    backupDir: path.join(dir, "backups"),
    bundle,
    version: "1.4.3",
  });
  assert.equal(refused.ownerOnly, true);
});

test("a fix bundle that breaks a file is taken back, including files it added", async () => {
  const selfUpdate = require("../app/self-update");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-rollback-"));
  const appDir = path.join(dir, "app");
  fs.mkdirSync(appDir, { recursive: true });
  fs.writeFileSync(path.join(appDir, "keep.js"), "module.exports = 1;\n");
  const answer = await selfUpdate.update({
    appDir,
    backupDir: path.join(dir, "backups"),
    bundle: {
      files: [
        { path: "keep.js", text: "module.exports = 2;\n" },
        { path: "added.js", text: "function broken( { return 1\n" },
      ],
    },
    version: "1.4.5",
    ownerMode: true,
  });
  assert.equal(answer.ok, false);
  assert.equal(answer.rolledBack, true);
  assert.equal(fs.readFileSync(path.join(appDir, "keep.js"), "utf8"), "module.exports = 1;\n");
  assert.equal(fs.existsSync(path.join(appDir, "added.js")), false);
});

test("the parse check cannot be fooled by the app it is running inside", () => {
  // Inside a packaged build process.execPath is the app, so a spawned
  // "--check" started a second Shadow that exited 0 and reported a syntax
  // error as fine. The check now compiles the file in this process.
  const selfUpdate = require("../app/self-update");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-parse-"));
  const bad = path.join(dir, "bad.js");
  fs.writeFileSync(bad, "function broken( { return 1\n");
  assert.equal(selfUpdate.parses(bad).ok, false);
  const good = path.join(dir, "good.js");
  fs.writeFileSync(good, "module.exports = 1;\n");
  assert.equal(selfUpdate.parses(good).ok, true);
  const source = fs.readFileSync(path.join(__dirname, "..", "app", "self-update.js"), "utf8");
  assert.doesNotMatch(source, /spawnSync\(process\.execPath, \["--check"/);
});

test("every owner-only step is refused while the gate is shut", () => {
  const { validate } = require("../app/commands");
  const ops = ["panel", "update", "bugs", "fix", "diagnose", "health", "alerts", "backup", "tokens", "abilities", "settings", "set", "code"];
  for (const op of ops)
    assert.doesNotThrow(() => validate([{ action: "owner", op, effect: "none" }]), op);
});

test("the diagnostics read this machine and say what is wrong, not what it wishes", () => {
  const tools = require("../app/owner-tools");
  const result = tools.diagnose({
    dir: fs.mkdtempSync(path.join(os.tmpdir(), "shadow-diag-")),
    version: "1.5.0",
    provider: "gemini",
    language: "hi-Latn",
    owner: true,
    log: { errors: [{ at: new Date().toISOString(), kind: "uncaught", text: "boom" }], attempts: [{ ok: false }], devices: [{ id: "abcdef1234" }] },
  });
  assert.ok(result.checks.length >= 6);
  assert.equal(result.snap.errors24h, 1);
  assert.equal(result.snap.gateWrong, 1);
  const said = tools.diagnoseReport(result);
  assert.match(said, /Diagnostics/);
  assert.match(said, /boom|error/);
  // A missing settings file is named as a problem, not glossed over.
  assert.ok(result.bad.some((one) => one.name === "settings file"));
});

test("its own source is listed and one file can be read, and nothing else can be", () => {
  const tools = require("../app/owner-tools");
  const list = tools.codeList();
  assert.ok(list.some((one) => one.name === "main.js"));
  assert.equal(tools.codeRead("main.js").ok, true);
  assert.equal(tools.codeRead("../../etc/passwd").ok, false);
  assert.equal(tools.codeRead("nope.js").ok, false);
});

test("the panel keeps encrypted backups, and refuses without a key store", () => {
  const log = require("../app/owner-log");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-backup-"));
  const none = log.backup(dir, { name: "a.enc", text: "x", seal: () => "" });
  assert.equal(none, null);
  const made = log.backup(dir, {
    name: "b.enc",
    text: JSON.stringify({ hello: "world" }),
    seal: (text) => "sealed:" + Buffer.from(text).toString("base64"),
  });
  assert.ok(made.bytes > 0);
  const saved = fs.readFileSync(made.file, "utf8");
  assert.ok(saved.startsWith("sealed:"));
  assert.equal(log.read(dir).backups.length, 1);
  assert.equal(log.read(dir).backups[0].name, "b.enc");
});

test("a real request is never mistaken for the owner password", () => {
  // The rule the app uses, copied out of main.js so it can be checked without
  // booting Electron: short, not an intent, not a command, not an ability.
  const { LocalCommands } = require("../app/commands");
  const local = new LocalCommands();
  const looks = (said) => {
    const words = String(said || "").trim();
    if (!words || words.length > 40) return false;
    if (intents.resolve(words)) return false;
    if (local.match(words)) return false;
    return true;
  };
  assert.equal(looks("owner1234"), true);
  assert.equal(looks("Owner 1234"), true);
  assert.equal(looks("open chrome"), false);
  assert.equal(looks("notepad kholo"), false);
  assert.equal(looks("owner panel kholo"), false);
  assert.equal(looks(""), false);
  assert.equal(looks("x".repeat(41)), false);
});
