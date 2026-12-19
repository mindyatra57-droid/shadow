"use strict";
// WhatsApp bans numbers that message fast. This module only ever sends one
// message per call, and this gate makes fast repeats impossible even if the
// model asks for them in a loop.
const fs = require("node:fs");

const LIMITS = {
  minGapMs: 15000, // 15 s between any two sends
  perHour: 20, // 20 messages in any rolling hour
  perDay: 60, // 60 in any rolling day
  duplicateMs: 10 * 60 * 1000, // same text to the same chat twice in 10 min
};

function readState(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    return {
      sent: Array.isArray(raw.sent) ? raw.sent.filter((n) => Number.isFinite(n)) : [],
      last: raw.last && typeof raw.last === "object" ? raw.last : {},
    };
  } catch {
    return { sent: [], last: {} };
  }
}

function writeState(file, state) {
  const now = Date.now();
  const sent = state.sent.filter((t) => now - t < 24 * 60 * 60 * 1000).slice(-200);
  fs.writeFileSync(file, JSON.stringify({ sent, last: state.last }, null, 2));
}

// allowed: may this message go out right now?
function check(state, { chatId, text, now = Date.now() }, limits = LIMITS) {
  const sent = state.sent || [];
  const lastSend = sent.length ? sent[sent.length - 1] : 0;
  if (lastSend && now - lastSend < limits.minGapMs) {
    return {
      allowed: false,
      reason: "too_soon",
      waitMs: limits.minGapMs - (now - lastSend),
      line: `Just sent a message ${Math.round((now - lastSend) / 1000)}s ago. WhatsApp flags numbers that message fast, so I wait 15 seconds between messages.`,
    };
  }
  const hour = sent.filter((t) => now - t < 60 * 60 * 1000).length;
  if (hour >= limits.perHour) {
    const oldest = sent.find((t) => now - t < 60 * 60 * 1000) || now;
    return {
      allowed: false,
      reason: "hour_cap",
      waitMs: limits.perHour && oldest + 60 * 60 * 1000 - now,
      line: `Already sent ${hour} messages in the last hour. The cap is ${limits.perHour} so your number does not get flagged. I will send again after ${minutes(oldest + 60 * 60 * 1000 - now)}.`,
    };
  }
  const day = sent.filter((t) => now - t < 24 * 60 * 60 * 1000).length;
  if (day >= limits.perDay) {
    return {
      allowed: false,
      reason: "day_cap",
      waitMs: 0,
      line: `Already sent ${day} messages today. The daily cap is ${limits.perDay}. I will not send more from WhatsApp today.`,
    };
  }
  const lastText = state.last && state.last[chatId];
  if (lastText && lastText.text === text && now - lastText.at < limits.duplicateMs) {
    return {
      allowed: false,
      reason: "duplicate",
      waitMs: limits.duplicateMs - (now - lastText.at),
      line: "That exact message already went to this chat minutes ago. I did not send it twice.",
    };
  }
  return { allowed: true };
}

function minutes(ms) {
  const m = Math.max(1, Math.ceil(ms / 60000));
  return m === 1 ? "a minute" : `${m} minutes`;
}

function record(state, { chatId, text, now = Date.now() }) {
  state.sent = [...(state.sent || []), now].slice(-200);
  state.last = { ...(state.last || {}), [chatId]: { text, at: now } };
  return state;
}

module.exports = { LIMITS, check, record, readState, writeState, minutes };
