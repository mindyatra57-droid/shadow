// Some tests read the upstream project's own demo, design and docs assets.
// This build does not carry them: they are not part of the app that ships.
// Those tests skip with the reason named, instead of failing every run and
// turning a red baseline into something everyone learns to ignore.
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..", "..");

function missing(relatives) {
  const gone = (relatives || []).filter(
    (one) => !fs.existsSync(path.join(root, one)),
  );
  return gone.length ? "not part of this build: " + gone.join(", ") : "";
}

module.exports = { missing, root };
