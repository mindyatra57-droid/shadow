// His own links, resolved the way the app resolves them: by name, to his page.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Links, plan } = require("../app/links");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-links-"));
const store = new Links({ file: path.join(dir, "links.json") });

const asked = [
  "mera Instagram kholo",
  "open my Instagram",
  "Instagram kholo",
  "mera portfolio kholo",
  "portfolio kholo",
  "open my portfolio",
  "mera website kholo",
];
const answered = asked.map((said) => {
  const answer = plan(store, said);
  return { said, kind: answer.kind, url: answer.url || null };
});
const refused = [
  "instagram search karo",
  "google par portfolio dhoondo",
  "open chrome",
].map((said) => ({ said, kind: plan(store, said).kind }));

console.log(
  "AUDIT-JSON " +
    JSON.stringify({
      answered,
      refused,
      instagram: store.list().find((entry) => entry.id === "instagram").url,
      portfolio: store.list().find((entry) => entry.id === "portfolio").url,
    }),
);
fs.rmSync(dir, { recursive: true, force: true });
