"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const limiter = require("../src/limiter");

const now = 1_700_000_000_000;
const base = { minGapMs: 15000, perHour: 20, perDay: 60, duplicateMs: 600000 };

test("first message always goes", () => {
  assert.equal(limiter.check({ sent: [], last: {} }, { chatId: "a", text: "hi", now }, base).allowed, true);
});

test("a message 5 seconds after another waits", () => {
  const verdict = limiter.check({ sent: [now - 5000], last: {} }, { chatId: "a", text: "hi", now }, base);
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, "too_soon");
  assert.equal(verdict.waitMs, 10000);
  assert.match(verdict.line, /15 seconds/);
});

test("the hour cap counts only the last hour", () => {
  const old = now - 2 * 60 * 60 * 1000;
  const sent = [old, now - 300000, now - 200000, now - 100000];
  const verdict = limiter.check({ sent, last: {} }, { chatId: "a", text: "hi", now }, { ...base, perHour: 3 });
  assert.equal(verdict.reason, "hour_cap");
});

test("the day cap counts the last day", () => {
  // one every 20 minutes for 20 hours: the hour cap never fires, the day cap does
  const sent = Array.from({ length: 60 }, (_, i) => now - (i + 1) * 20 * 60 * 1000);
  const verdict = limiter.check({ sent, last: {} }, { chatId: "a", text: "hi", now }, base);
  assert.equal(verdict.reason, "day_cap");
});

test("the same text to the same chat is not repeated inside ten minutes", () => {
  const last = { a: { text: "ok", at: now - 60000 } };
  const verdict = limiter.check({ sent: [now - 60000], last }, { chatId: "a", text: "ok", now }, { ...base, minGapMs: 0 });
  assert.equal(verdict.reason, "duplicate");
});

test("the same text to a different chat is fine", () => {
  const last = { a: { text: "ok", at: now - 60000 } };
  const verdict = limiter.check({ sent: [now - 60000], last }, { chatId: "b", text: "ok", now }, { ...base, minGapMs: 0 });
  assert.equal(verdict.allowed, true);
});

test("recording trims the log to the last day", () => {
  const state = { sent: [now - 25 * 60 * 60 * 1000, now - 1000], last: {} };
  const next = limiter.record(state, { chatId: "a", text: "hi", now });
  assert.equal(next.sent.length, 3);
});
