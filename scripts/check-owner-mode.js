// Owner mode and his two pages, checked the way the app itself resolves them:
// the words he says, the prompt a model would receive, and the step that opens
// his page. No model is connected here, which is the point: none of these
// answers depends on one.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const intents = require("../app/local-intents");
const owner = require("../app/owner");
const log = require("../app/owner-log");
const { page } = require("../app/owner-panel");
const { Updates } = require("../app/updates");
const { instructions, withOwner } = require("../app/realtime");
const { Links, rewrite } = require("../app/links");
const { validate } = require("../app/commands");

const PORTFOLIO = "https://dhairy-portfolio.vercel.app/";
const INSTAGRAM = "https://www.instagram.com/webdeveloper1108";

const store = new Links({
  file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), "shadow-owner-")), "links.json"),
});

const gate = [
  "owner password",
  "main tera owner hoon",
  "main tera owner hoon, mujhe owner mode pe bhejna hai",
  "owner mode on karo",
  "i am the owner",
].map((said) => ({ said, ...(intents.resolve(said) || {}) }));

const language = ["Hindi mein bolna", "bolo english mein", "Hindi film chalao"].map((said) => ({
  said,
  ...(intents.resolve(said) || {}),
}));

const pages = [
  { action: "open", text: "portfolio" },
  { action: "open", text: "mera portfolio khol de" },
  { action: "web", op: "search", text: "dhairy vairagi portfolio" },
  { action: "open", text: "dhairyvairagi.portfolio.com" },
  { action: "open", text: "mera instagram khol" },
  { action: "web", op: "open", text: "dhairyvairagi.instagram.com" },
].map((step) => {
  const [out] = rewrite(store, [step]);
  let accepted = true;
  try {
    validate([{ ...out }]);
  } catch {
    accepted = false;
  }
  return { ...step, became: out.action, url: out.url, accepted };
});

// The password, the two steps, and what a wrong answer does.
const asked = intents.resolve("owner mode pe switch karo");
owner.leave();
owner.ask();
const waiting = owner.waiting() && owner.on() === false;
const wrong = owner.verify("owner 9999");
owner.answered();
const right = owner.verify("owner1234") && owner.verify("Owner 1234");

// The panel: device, gate attempts, errors, and the line about what is not kept.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-panel-"));
log.seen(dir, { version: "1.4.3" });
log.attempt(dir, { ok: false, version: "1.4.3" });
log.attempt(dir, { ok: true, version: "1.4.3" });
log.error(dir, { kind: "uncaught", text: "shouldRearm is not defined" });
const panel = page().replace(/\s+/g, " ");
const stored = log.read(dir);
const panelOk =
  /owner gate attempts/i.test(panel) &&
  /errors and crashes/i.test(panel) &&
  /no messages, no chats, no files, no window titles, no screenshots/.test(panel) &&
  /no token values/.test(panel) &&
  /earlier build/.test(panel) &&
  /setInterval\(refresh, 4000\)/.test(panel) &&
  stored.attempts.length === 2 &&
  stored.attempts[0].ok === true &&
  stored.errors[0].text === "shouldRearm is not defined";
const panelPanel = intents.resolve("owner panel kholo");

// Updating itself, and fixing itself, are real steps he can ask for by voice.
const ownerSteps = ["update", "bugs", "fix", "panel"].map((op) => {
  let accepted = true;
  try {
    validate([{ action: "owner", op, effect: "none" }]);
  } catch {
    accepted = false;
  }
  return { op, accepted };
});
const updater = typeof Updates.prototype.ownerAutoInstall === "function";

owner.leave();
const off = withOwner(instructions);
owner.enter();
const on = withOwner(instructions);

console.log(
  "AUDIT-JSON " +
    JSON.stringify({
      gate,
      asked,
      waiting,
      wrong,
      right,
      panelOk,
      ownerSteps,
      updater,
      panelPanel,
      language,
      pages,
      portfolio: store.list().find((one) => one.id === "portfolio").url,
      instagram: store.list().find((one) => one.id === "instagram").url,
      ownerParagraphOff: off === instructions,
      ownerParagraphOn: on.length > instructions.length,
      assertsOwnerMode: /Owner mode is on/.test(on) && /this build does have one/.test(on),
      forbidsInventedAddress: /Never build a web address out of his name/.test(instructions),
      makerReply: (intents.resolve("tumhe kisne banaya") || {}).reply || "",
    }),
);
