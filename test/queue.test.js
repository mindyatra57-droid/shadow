require("../app/i18n").setBrandName(null);
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Queue } = require("../app/queue");

const temp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "q-")), "queue.json");

test("tasks run in order, one at a time", () => {
  const q = new Queue({ file: temp() });
  q.add("first");
  q.add("second");
  assert.equal(q.size, 2);
  const a = q.take();
  assert.equal(a.text, "first");
  assert.equal(q.take(), null, "a second loop must not take another task");
  q.done(a.id, "ok");
  const b = q.take();
  assert.equal(b.text, "second");
  q.fail(b.id, "boom");
  assert.equal(q.take(), null);
  assert.equal(q.items[1].status, "failed");
});

test("the queue survives a restart, and a task caught mid-run waits", () => {
  const file = temp();
  const q = new Queue({ file });
  q.add("one");
  const taken = q.take();
  const again = new Queue({ file });
  assert.equal(again.running, null);
  assert.equal(again.items[0].status, "waiting");
  assert.equal(again.take().id, taken.id);
});

test("the stop switch cancels what is waiting and what is running", () => {
  const q = new Queue({ file: temp() });
  q.add("one");
  q.add("two");
  const running = q.take();
  q.stop();
  assert.equal(q.size, 0);
  assert.equal(q.running, null);
  assert.equal(q.items.find((i) => i.id === running.id).status, "cancelled");
  assert.equal(q.take(), null);
});

test("empty text is not a task", () => {
  const q = new Queue({ file: temp() });
  assert.equal(q.add("   "), null);
  assert.equal(q.size, 0);
});

test("a queued task that ends says what happened", () => {
  const { notice } = require("../app/queue");
  const task = { text: "export the site as a zip" };
  assert.match(notice(task, true), /export the site as a zip/);
  assert.match(notice(task, true), /done/i);
  const failed = notice(task, false, "no space left on the disk");
  assert.match(failed, /failed/i);
  assert.match(failed, /export the site as a zip/);
  assert.match(failed, /no space left/);
  // One line, whatever he asked for.
  assert.ok(notice({ text: "x".repeat(500) }, true).length < 120);
  assert.match(notice({}, true), /Task/);
});
