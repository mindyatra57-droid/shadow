const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// The notes page is a plain script that runs against the DOM, so it is loaded
// here into a small stand-in for a window: enough of document for the page to
// draw itself, and a bridge whose answers the test decides when to release.
function loadPage() {
  const elements = new Map();
  function element(id = "") {
    const node = {
      id,
      value: "",
      textContent: "",
      className: "",
      disabled: false,
      dataset: {},
      children: [],
      append(...kids) {
        this.children.push(...kids);
      },
      replaceChildren(...kids) {
        this.children = kids;
      },
      setAttribute() {},
      getBoundingClientRect: () => ({ x: 0, y: 0, width: 10, height: 10 }),
    };
    return node;
  }
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element(id));
      return elements.get(id);
    },
    createElement: () => element(),
    createTextNode: (text) => ({ text }),
    querySelectorAll: () => [],
  };
  const window = {};
  const sandbox = { window, document, console, performance };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "..", "app", "notes-page.js"), "utf8"),
    sandbox,
    { filename: "notes-page.js" },
  );
  return { window, document, elements };
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => (resolve = done));
  return { promise, resolve };
}

test("a slow earlier search does not replace the newer one's list", async () => {
  const { window } = loadPage();
  const first = deferred();
  const second = deferred();
  const asked = [];
  window.studyBridge = {
    notesLoad(query) {
      asked.push(query);
      return asked.length === 1 ? first.promise : second.promise;
    },
    close() {},
  };
  window.NOTES.setNotes([
    { at: 1, title: "Fee", text: "fee is due Friday", preview: "fee", day: "today" },
  ]);
  const slow = window.NOTES.apply({ act: "find", text: "fe" });
  const fast = window.NOTES.apply({ act: "find", text: "fee" });
  // The newer search answers first, then the older one lands late.
  second.resolve([{ at: 1, title: "Fee", text: "fee is due Friday" }]);
  const fresh = await fast;
  assert.equal(fresh.ok, true);
  first.resolve([]);
  const stale = await slow;
  assert.equal(stale.stale, true);
  // The late answer did not empty the list the person is looking at.
  assert.equal(window.NOTES.state().notes, 1);
  assert.equal(window.NOTES.state().title, "Fee");
});
