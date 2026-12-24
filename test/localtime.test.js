// A time a person reads is their own clock. Stored times are numbers; the text
// on screen and in a file name has to match the clock on the wall behind them.
const test = require("node:test");
const assert = require("node:assert/strict");

const { dayOf, monthOf, stampText } = require("../app/localtime");

test("a name carries the person's date, not UTC's", () => {
  // Run the check where the clock is not UTC, the way test/notes.test.js does:
  // 20:00 UTC is already the next day in Jaipur, and 04:00 UTC is still the day
  // before in New York, so one of the two has to disagree with UTC's date.
  const script =
    "const {dayOf}=require(" +
    JSON.stringify(require.resolve("../app/localtime")) +
    ");" +
    "console.log(dayOf(Date.UTC(2026,11,20,20,0,0)), dayOf(Date.UTC(2026,11,20,4,0,0)));";
  const printed = (zone) =>
    require("node:child_process")
      .execFileSync(process.execPath, ["-e", script], {
        env: { ...process.env, TZ: zone },
        encoding: "utf8",
      })
      .trim();
  assert.equal(printed("Asia/Kolkata"), "2026-12-21 2026-12-20");
  assert.equal(printed("America/New_York"), "2026-12-20 2026-12-19");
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
