// The About dialog names the work this app was built from. The rename that
// runs over every page must not rewrite that line: "Based on Shadow" would be
// false, and the credit is the one place the original name has to stay.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Just enough of a page for brand-dom.js: elements, text nodes, a body, and an
// observer whose callbacks the test fires itself.
function page(startingTitle = "") {
  const KEEP = "[data-brand-keep]";
  class Node {
    constructor(tag) {
      this.nodeType = 1;
      this.tagName = String(tag || "div").toUpperCase();
      this.childNodes = [];
      this.parentElement = null;
      this.dataset = {};
      this.style = {};
      this.attributes = new Map();
      this.listeners = {};
    }
    get textContent() {
      return this.childNodes.map((n) => (n.nodeType === 3 ? n.data : n.textContent)).join("");
    }
    set textContent(value) {
      this.childNodes = [text(String(value), this)];
    }
    append(...kids) {
      for (const kid of kids) {
        kid.parentElement = this;
        this.childNodes.push(kid);
      }
    }
    insertBefore(kid, before) {
      kid.parentElement = this;
      const at = before ? this.childNodes.indexOf(before) : -1;
      if (at < 0) this.childNodes.push(kid);
      else this.childNodes.splice(at, 0, kid);
    }
    hasAttribute(name) {
      return this.attributes.has(name);
    }
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
      if (name === "data-brand-keep") this.dataset.brandKeep = "";
    }
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    }
    closest(selector) {
      for (let node = this; node && node.nodeType === 1; node = node.parentElement) {
        if (selector === KEEP) {
          if (Object.hasOwn(node.dataset, "brandKeep")) return node;
        } else if (
          selector
            .split(",")
            .map((s) => s.trim().toUpperCase())
            .includes(node.tagName)
        )
          return node;
      }
      return null;
    }
    querySelector() {
      return null;
    }
    showModal() {}
    focus() {}
    close() {}
  }
  const text = (data, parent) => ({ nodeType: 3, data, parentElement: parent });
  const body = new Node("body");
  const aside = new Node("aside");
  body.append(aside);
  const document = {
    title: startingTitle,
    body,
    readyState: "complete",
    documentElement: { classList: { contains: () => false, add() {} } },
    createElement: (tag) => new Node(tag),
    querySelector: (sel) => (sel === "aside" ? aside : null),
    querySelectorAll: () => [],
    addEventListener() {},
  };
  let fire = null;
  class MutationObserver {
    constructor(fn) {
      fire = fn;
    }
    observe() {}
  }
  const brand = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "app", "brand-data.js"), "utf8")
    .replace(/^[\s\S]*?const brand = /, "")
    .replace(/;\s*root\.BRAND[\s\S]*$/, ""));
  const window = { BRAND: brand };
  const sandbox = { window, document, MutationObserver, console, performance };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "..", "app", "brand-dom.js"), "utf8"),
    sandbox,
    { filename: "brand-dom.js" },
  );
  return { body, brand, document, fire: (record) => fire && fire([record]), Node };
}

test("the About dialog keeps the credit it was built from", () => {
  const { body, brand, fire } = page();
  const dialog = body.childNodes.find((node) => node.id === "aboutBrand");
  assert.ok(dialog, "the About dialog was added to the page");
  const credit = dialog.childNodes.find((node) => node.tagName === "H3");
  assert.equal(credit.textContent, brand.about.basedOn);
  assert.match(credit.textContent, /Jiwa/);
  // The page observer sees the dialog appear and rewrites what it can.
  fire({ type: "childList", addedNodes: [dialog] });
  assert.equal(credit.textContent, brand.about.basedOn);
  // Everything else still gets the new name.
  const title = dialog.childNodes.find((node) => node.tagName === "H2");
  assert.equal(title.textContent, brand.name);
});

test("a window keeps its own word after the name", () => {
  // The old line set every window title to the bare name, so the editor's
  // window read "Shadow" instead of "Shadow Editor" and the overlay lost
  // "Overlay". The page's own word stays; only the name is replaced.
  const { brand } = page();
  for (const [before, after] of [
    ["Shadow Editor", "Shadow Editor"],
    ["Opensky Overlay", "Shadow Overlay"],
    ["Jiwa", "Shadow"],
    ["", "Shadow"],
  ]) {
    const { document: shown } = page(before);
    assert.equal(
      shown.title,
      after.replaceAll("Shadow", brand.name),
      JSON.stringify(before),
    );
  }
});
