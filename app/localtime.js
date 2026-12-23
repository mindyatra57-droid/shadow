// The clock on the person's own PC.
//
// A time that goes into a file name or onto the screen is read by them, so it
// has to be their wall clock. In Jaipur, 02:00 local is still 20:30 the evening
// before in UTC, so a drawing made then was being named yesterday and a note
// written then was filed under the day before. Stored times stay as numbers;
// only what a person reads is local.
//
// The same object in the page and in a test.
function parts(ms) {
  const at = new Date(ms == null ? Date.now() : ms);
  if (Number.isNaN(at.getTime())) throw Error("That is not a time.");
  const pad = (number) => String(number).padStart(2, "0");
  return {
    year: at.getFullYear(),
    month: pad(at.getMonth() + 1),
    day: pad(at.getDate()),
    hours: pad(at.getHours()),
    minutes: pad(at.getMinutes()),
    seconds: pad(at.getSeconds()),
  };
}

function dayOf(ms) {
  const at = parts(ms);
  return at.year + "-" + at.month + "-" + at.day;
}

function monthOf(ms) {
  const at = parts(ms);
  return at.year + "-" + at.month;
}

// 2026-12-20T15-30-00, the shape the app already used in file names.
function stampText(ms) {
  const at = parts(ms);
  return (
    at.year +
    "-" +
    at.month +
    "-" +
    at.day +
    "T" +
    at.hours +
    "-" +
    at.minutes +
    "-" +
    at.seconds
  );
}

const api = { dayOf, monthOf, stampText };
if (typeof module !== "undefined" && module.exports) module.exports = api;
if (typeof window !== "undefined") window.LocalTime = api;
