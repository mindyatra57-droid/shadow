"use strict";
// Adapter for Shadow's action call. Shadow's model emits one step
//   { action: "whatsapp", op: "status" | "unread" | "read" | "send" | "link",
//     chat: "Rahul", text: "haan bhai", limit: 10 }
// and gets back { text } to read out, plus the raw fields when useful.
const lines = require("./lines");

function clock(ms) {
  if (!ms) return "";
  const date = new Date(ms);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return sameDay ? time : `${date.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
}

function ago(ms, now = Date.now()) {
  if (!ms) return "";
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

function unreadText(rows) {
  if (!rows.length) return lines.no_chats;
  const head = `${rows.length} chat${rows.length === 1 ? "" : "s"} with unread messages:`;
  const body = rows.slice(0, 10).map((row, i) => {
    const who = row.isGroup ? `${row.name} (group)` : row.name;
    const preview = row.preview ? `: ${row.preview.slice(0, 90)}` : "";
    return `${i + 1}. ${who}, ${row.unread} new, ${ago(row.at)}${preview}`;
  });
  return [head, ...body].join("\n");
}

function readText(result) {
  if (!result.ok) {
    const extra = result.candidates && result.candidates.length ? ` Closest: ${result.candidates.join(", ")}.` : "";
    return result.line + extra;
  }
  const head = `${result.chat}${result.isGroup ? " (group)" : ""}, last ${result.messages.length} messages:`;
  const body = result.messages.map((m) => `${m.me ? "You" : m.from} (${clock(m.at)}): ${m.body || ""}`);
  return [head, ...body].join("\n");
}

async function run(step, service) {
  const op = String((step && step.op) || "status").toLowerCase();
  try {
    if (op === "status") {
      const status = service.status();
      const who = status.account && status.account.phone ? ` Linked as ${status.account.name || "you"} (+${status.account.phone}).` : "";
      return { text: status.line + who, status };
    }
    if (op === "link" || op === "login" || op === "qr") {
      const status = await service.linkNow();
      return { text: status.line, status };
    }
    if (op === "unread") {
      const rows = await service.unread();
      return { text: unreadText(rows), unread: rows };
    }
    if (op === "read") {
      const result = await service.read(step.chat, step.limit);
      return { text: readText(result), ...result };
    }
    if (op === "send" || op === "reply") {
      const result = await service.send(step.chat, step.text);
      const extra = !result.ok && result.candidates && result.candidates.length ? ` Closest: ${result.candidates.join(", ")}.` : "";
      return { text: result.line + extra, ...result };
    }
    return { text: `Unknown WhatsApp action: ${op}. Use status, unread, read, send or link.` };
  } catch (err) {
    const text = err && err.message === "not_linked" ? lines.not_linked : `WhatsApp is not reachable right now. ${service.line()}`;
    return { text, error: String((err && err.message) || err) };
  }
}

module.exports = { run, unreadText, readText, ago, clock };
