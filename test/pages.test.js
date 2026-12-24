// The app's pages and stylesheets are not JavaScript, so the machine pass does
// not parse them and nothing else reads them. These are the checks that keep a
// fix in a stylesheet from quietly coming back.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (name) => fs.readFileSync(path.join(__dirname, "..", "app", name), "utf8");
const block = (css, selector) => {
  const at = css.indexOf(selector + " {");
  if (at < 0) return "";
  return css.slice(at, css.indexOf("}", at) + 1);
};

test("the update button is the box its spinner is drawn against", () => {
  const css = read("jiwa.css");
  const button = block(css, "#upgrade");
  assert.match(button, /position:\s*relative/, "#upgrade must be positioned");
  assert.match(
    css,
    /#upgrade:disabled::after\s*\{[^}]*position:\s*absolute/,
    "the spinner is an absolutely positioned ::after",
  );
  // #updates is the relative box the spinner used to land on.
  assert.match(block(css, "#updates"), /position:\s*relative/);
});
