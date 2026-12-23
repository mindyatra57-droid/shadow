// A time a person reads is their own clock. Stored times are numbers; the text
// on screen and in a file name has to match the clock on the wall behind them.
const test = require("node:test");
const assert = require("node:assert/strict");

const { dayOf, monthOf, stampText } = require("../app/localtime");

test("a name carries the person's date, not UTC's", (t) => {
  const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);
  // One evening and one early morning in UTC: whichever side of UTC this
  // machine sits on, at least one of them falls on a different local date.
  const evening = Date.UTC(2026, 11, 20, 20, 0, 0);
  const morning = Date.UTC(2026, 11, 20, 4, 0, 0);
  if (new Date(evening).getTimezoneOffset() === 0)
    return t.skip("this machine's clock is UTC, where both dates agree");
  assert.equal(
    [evening, morning].some((ms) => dayOf(ms) !== utcDay(ms)),
    true,
    "a local clock that is not UTC disagrees with UTC somewhere in the day",
  );
});

test("the month a memory is filed under is the person's month", () => {
  const midnight = new Date(2026, 11, 31, 23, 30, 0).getTime();
  assert.equal(dayOf(midnight), "2026-12-31");
  assert.equal(monthOf(midnight), "2026-12");
  const newYear = new Date(2027, 0, 1, 0, 30, 0).getTime();
  assert.equal(dayOf(newYear), "2027-01-01");
  assert.equal(monthOf(newYear), "2027-01");
});

test("a file name keeps the shape the app already used", () => {
  assert.equal(stampText(new Date(2026, 11, 20, 9, 5, 7)), "2026-12-20T09-05-07");
  assert.match(stampText(), /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}$/);
});

test("a time that is not a time is refused, not written as NaN", () => {
  assert.throws(() => dayOf("nonsense"), /not a time/);
  assert.throws(() => stampText(Number.NaN), /not a time/);
});
