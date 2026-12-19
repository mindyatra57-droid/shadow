"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const action = require("../src/action");

function fake(overrides = {}) {
  return {
    status: () => ({ state: "linked", line: "WhatsApp is linked and listening.", account: { name: "Dhairy", phone: "919462240670" } }),
    linkNow: async () => ({ line: "The code is on screen." }),
    unread: async () => [
      { name: "Rahul", isGroup: false, unread: 2, preview: "kal milte hai", at: Date.now() - 120000 },
      { name: "Office", isGroup: true, unread: 5, preview: "meeting 4 baje", at: Date.now() - 600000 },
    ],
    read: async () => ({
      ok: true,
      chat: "Rahul",
      isGroup: false,
      messages: [
        { from: "Rahul", body: "kal milte hai?", me: false, at: Date.now() - 600000 },
        { from: "you", body: "haan 5 baje", me: true, at: Date.now() - 300000 },
      ],
    }),
    send: async () => ({ ok: true, chat: "Rahul", line: "Sent to Rahul." }),
    line: () => "WhatsApp is linked and listening.",
    ...overrides,
  };
}

test("status reads as one line with the linked number", async () => {
  const result = await action.run({ op: "status" }, fake());
  assert.match(result.text, /linked/i);
  assert.match(result.text, /919462240670/);
});

test("unread lists chats with counts and a preview", async () => {
  const result = await action.run({ op: "unread" }, fake());
  assert.match(result.text, /2 chats with unread messages/);
  assert.match(result.text, /Rahul, 2 new/);
  assert.match(result.text, /Office \(group\), 5 new/);
});

test("read renders a small transcript with who said what", async () => {
  const result = await action.run({ op: "read", chat: "Rahul" }, fake());
  assert.match(result.text, /Rahul, last 2 messages/);
  assert.match(result.text, /Rahul \(.*\): kal milte hai\?/);
  assert.match(result.text, /You \(.*\): haan 5 baje/);
});

test("a missing chat includes the closest names", async () => {
  const service = fake({
    read: async () => ({ ok: false, reason: "not_found", line: "I could not find a chat called Rah.", candidates: ["Rahul Sharma"] }),
  });
  const result = await action.run({ op: "read", chat: "Rah" }, service);
  assert.match(result.text, /could not find/);
  assert.match(result.text, /Rahul Sharma/);
});

test("send returns the one-line confirmation", async () => {
  const result = await action.run({ op: "send", chat: "Rahul", text: "haan" }, fake());
  assert.equal(result.text, "Sent to Rahul.");
});

test("an unknown op tells the model what is allowed", async () => {
  const result = await action.run({ op: "archive" }, fake());
  assert.match(result.text, /Unknown WhatsApp action/);
});

test("a thrown error becomes a spoken line, not a crash", async () => {
  const service = fake({
    unread: async () => {
      throw new Error("not_linked");
    },
  });
  const result = await action.run({ op: "unread" }, service);
  assert.match(result.text, /not linked/i);
  assert.equal(result.error, "not_linked");
});
