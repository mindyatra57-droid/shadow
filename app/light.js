// Light mode: the same app with nothing moving.
//
// A laptop that hangs is usually short of memory, not short of features. Light
// mode turns the animated backdrop off, keeps one Shadow window open at a time,
// and lets the app stop drawing frames it does not need. It turns itself on when
// the machine looks small, and he can set it either way.
const MB = 1024 * 1024;

// "auto" decides from the machine itself: little memory, or little of it free.
function decide({ setting = "auto", total = 0, free = 0 } = {}) {
  if (setting === "on") return { on: true, why: "he turned it on" };
  if (setting === "off") return { on: false, why: "he turned it off" };
  const memory = Number(total) || 0;
  const spare = Number(free) || 0;
  if (memory && memory <= 6 * 1024 * MB)
    return { on: true, why: "this PC has " + Math.round(memory / 1024 / MB) + " GB of memory" };
  if (memory && spare && spare < 700 * MB)
    return { on: true, why: "only " + Math.round(spare / MB) + " MB of memory is free" };
  return { on: false, why: "this PC has room" };
}

function fromMachine(setting, machine) {
  const total = machine && machine.totalmem ? machine.totalmem() : 0;
  const free = machine && machine.freemem ? machine.freemem() : 0;
  return decide({ setting, total, free });
}

module.exports = { decide, fromMachine };
