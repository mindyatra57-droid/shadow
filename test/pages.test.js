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
  const css = read("shadow.css");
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

test("no stylesheet or page asks for a token that does not exist", () => {
  // Three names in app/bar.css were spelled wrong and carried fallbacks, so
  // they quietly ignored the theme: the attached-file note and the chips were a
  // fixed grey in both light and dark, and the chip text missed the type scale.
  const app = path.join(__dirname, "..", "app");
  const styles = fs
    .readdirSync(app)
    .filter((name) => /\.(css|html)$/.test(name))
    .map((name) => ({ name, text: read(name) }));
  for (const name of ["controls/review.css", "controls/review.html"])
    styles.push({ name, text: fs.readFileSync(path.join(app, name), "utf8") });
  const defined = new Set();
  for (const { text } of styles)
    for (const [, name] of text.matchAll(/(--[a-z0-9-]+)\s*:/g)) defined.add(name);
  for (const name of fs.readdirSync(app).filter((f) => f.endsWith(".js")))
    for (const [, set] of read(name).matchAll(/setProperty\(\s*["'](--[a-z0-9-]+)/g))
      defined.add(set);
  const missing = [];
  for (const { name, text } of styles)
    for (const [, used] of text.matchAll(/var\((--[a-z0-9-]+)/g))
      if (!defined.has(used)) missing.push(name + ": " + used);
  assert.deepEqual(missing, []);
});
