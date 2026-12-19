"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { WhatsAppService } = require("../src/service");
const { chat, factory, tick } = require("./helpers");

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "shadow-wa-"));
}

function service(overrides = {}) {
  const created = [];
  const dir = tmpDir();
  const wa = new WhatsAppService({
    dataDir: dir,
    createClient: factory(created),
    browser: () => ({ path: "/usr/bin/google-chrome", name: "Chrome" }),
    reconnectMs: 30,
    backgroundSwitchMs: 10,
    ...overrides,
  });
  return { wa, created, dir };
}

test("no browser: says which program is missing instead of hanging", async () => {
  const { wa } = service({ browser: () => null });
  await wa.start();
  assert.equal(wa.state, "error");
  assert.match(wa.line(), /Chrome or Edge/);
  assert.equal(wa.status().linked, false);
});

test("qr: a scan line, a png on disk, and the state is qr", async () => {
  const { wa, created, dir } = service();
  await wa.start();
  const client = created[0];
  const seen = [];
  wa.on("qr", (q) => seen.push(q));
  client.emit("qr", "2@abc,def,ghi");
  await tick(50);
  assert.equal(wa.state, "qr");
  assert.match(wa.line(), /scan/i);
  assert.equal(seen.length, 1);
  assert.ok(fs.existsSync(path.join(dir, "qr.png")));
  assert.ok(fs.statSync(path.join(dir, "qr.png")).size > 100);
  assert.equal(seen[0].attempt, 1);
});

test("a second qr is described as a timed-out code, not the first one", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  client.emit("qr", "one");
  await tick(30);
  const seen = [];
  wa.on("qr", (q) => seen.push(q));
  client.emit("qr", "two");
  await tick(30);
  assert.match(seen[0].line, /timed out|fresh/i);
});

test("ready: linked, account known, one line", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  client.info = { pushname: "Dhairy", wid: { user: "919462240670" } };
  const ready = [];
  wa.on("ready", (r) => ready.push(r));
  client.emit("ready");
  assert.equal(wa.state, "linked");
  assert.equal(ready[0].account.phone, "919462240670");
  assert.match(wa.line(), /linked/i);
});

test("auth timeout with a qr shown: says the code expired", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  client.emit("qr", "one");
  await tick(30);
  const errors = [];
  wa.on("failure", (e) => errors.push(e));
  client._reject("auth timeout");
  await tick(30);
  assert.equal(errors.length, 1);
  assert.match(errors[0].line, /timed out/i);
  assert.equal(wa.state, "error");
});

test("auth timeout with no qr: blames the load, not the phone", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  const errors = [];
  wa.on("failure", (e) => errors.push(e));
  client._reject(new Error("Waiting failed: 30000ms exceeded"));
  await tick(30);
  assert.match(errors[0].line, /did not load/i);
});

test("logout on the phone: asks for a fresh scan, does not retry silently", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  client.emit("ready");
  const errors = [];
  wa.on("failure", (e) => errors.push(e));
  client.emit("disconnected", "LOGOUT");
  assert.equal(wa.state, "logged_out");
  assert.match(wa.line(), /unlinked from your phone/i);
  assert.equal(errors.length, 1);
});

test("dropped session: reconnects once on its own", async () => {
  const { wa, created } = service();
  await wa.start();
  created[0].emit("ready");
  created[0].emit("disconnected", "CONFLICT");
  assert.equal(wa.state, "disconnected");
  await tick(80);
  assert.equal(created.length, 2, "a second browser session was opened");
  assert.equal(created[0].destroyed, true);
});

test("unread: only chats with new messages, newest first", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  client.chats = [
    chat({ name: "Rahul", user: "911", unread: 2, at: 2000, preview: "kal milte hai" }),
    chat({ name: "Mummy", user: "912", unread: 0, at: 3000 }),
    chat({ name: "Office", user: "913", unread: 5, at: 4000, group: true, preview: "meeting 4 baje" }),
  ];
  client.emit("ready");
  const rows = await wa.unread();
  assert.deepEqual(rows.map((r) => r.name), ["Office", "Rahul"]);
  assert.equal(rows[0].unread, 5);
  assert.equal(rows[0].isGroup, true);
});

test("read: finds the chat by partial name and returns its messages", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  client.chats = [
    chat({
      name: "Rahul Sharma",
      user: "911",
      messages: [
        { body: "kal milte hai?", from: "Rahul", at: 1000 },
        { body: "haan 5 baje", me: true, at: 2000 },
      ],
    }),
  ];
  client.emit("ready");
  const result = await wa.read("rahul", 10);
  assert.equal(result.ok, true);
  assert.equal(result.chat, "Rahul Sharma");
  assert.equal(result.messages.length, 2);
  assert.equal(result.messages[0].from, "Rahul");
  assert.equal(result.messages[1].me, true);
});

test("read: two chats with the same name are reported, never guessed", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  client.chats = [chat({ name: "Rahul", user: "911" }), chat({ name: "Rahul", user: "912" })];
  client.emit("ready");
  const result = await wa.read("Rahul");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "ambiguous");
  assert.equal(result.candidates.length, 2);
});

test("read: unknown name suggests the closest ones", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  client.chats = [chat({ name: "Rahul Sharma", user: "911" }), chat({ name: "Rohit", user: "912" })];
  client.emit("ready");
  const result = await wa.read("Rah");
  assert.equal(result.ok, true, "a unique prefix resolves");
  const missing = await wa.read("Zzz");
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, "not_found");
});

test("send: one message to the named chat, recorded on disk", async () => {
  const { wa, created, dir } = service();
  await wa.start();
  const client = created[0];
  client.chats = [chat({ name: "Rahul", user: "911" })];
  client.emit("ready");
  const result = await wa.send("Rahul", "haan bhai, kal 5 baje");
  assert.equal(result.ok, true);
  assert.deepEqual(client.sent, [{ id: "911@c.us", text: "haan bhai, kal 5 baje" }]);
  const state = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(state.sent.length, 1);
});

test("send: a second message right after is refused with the reason", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  client.chats = [chat({ name: "Rahul", user: "911" })];
  client.emit("ready");
  await wa.send("Rahul", "pehla");
  const second = await wa.send("Rahul", "doosra");
  assert.equal(second.ok, false);
  assert.equal(second.reason, "too_soon");
  assert.equal(client.sent.length, 1);
  assert.match(second.line, /15 seconds|flags/i);
});

test("send: the same text twice in ten minutes is not sent twice", async () => {
  const { wa, created } = service({ limits: { minGapMs: 0, perHour: 100, perDay: 100, duplicateMs: 600000 } });
  await wa.start();
  const client = created[0];
  client.chats = [chat({ name: "Rahul", user: "911" })];
  client.emit("ready");
  await wa.send("Rahul", "ok");
  const again = await wa.send("Rahul", "ok");
  assert.equal(again.ok, false);
  assert.equal(again.reason, "duplicate");
});

test("send: an hourly cap stops a loop before WhatsApp does", async () => {
  const { wa, created } = service({ limits: { minGapMs: 0, perHour: 2, perDay: 100, duplicateMs: 0 } });
  await wa.start();
  const client = created[0];
  client.chats = [chat({ name: "Rahul", user: "911" })];
  client.emit("ready");
  await wa.send("Rahul", "one");
  await wa.send("Rahul", "two");
  const third = await wa.send("Rahul", "three");
  assert.equal(third.ok, false);
  assert.equal(third.reason, "hour_cap");
  assert.equal(client.sent.length, 2);
});

test("send before linking: says so instead of failing in the browser", async () => {
  const { wa } = service();
  const result = await wa.send("Rahul", "hi");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "not_linked");
  assert.match(result.line, /not linked/i);
});

test("empty text is refused", async () => {
  const { wa, created } = service();
  await wa.start();
  created[0].emit("ready");
  const result = await wa.send("Rahul", "   ");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "empty");
});

test("an incoming message is surfaced with the sender's name", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  const seen = [];
  wa.on("message", (m) => seen.push(m));
  const incoming = {
    fromMe: false,
    from: "911@c.us",
    body: "kal aa raha hai?",
    timestamp: 1700000000,
    type: "chat",
    hasMedia: false,
    _data: { notifyName: "Rahul" },
    getChat: async () => ({ name: "Rahul" }),
  };
  client.emit("message", incoming);
  await tick(30);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].from, "Rahul");
  assert.equal(seen[0].body, "kal aa raha hai?");
});

test("his own outgoing message is not reported as new", async () => {
  const { wa, created } = service();
  await wa.start();
  const seen = [];
  wa.on("message", (m) => seen.push(m));
  created[0].emit("message", { fromMe: true, from: "911@c.us", body: "ok", type: "chat", getChat: async () => ({}) });
  await tick(20);
  assert.equal(seen.length, 0);
});

test("status before anything is linked points at the link step", async () => {
  const { wa } = service();
  assert.match(wa.line(), /not linked|link WhatsApp/i);
});

test("an incoming message is never answered by itself", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  client.chats = [chat({ name: "Rahul", user: "911" })];
  client.info = { pushname: "Dhairy", wid: { user: "919462240670" } };
  client.emit("ready");
  await tick(20);
  // Nothing in this module sends unless he asks for one chat and one text.
  client.emit("message", {
    fromMe: false,
    from: "911@c.us",
    body: "kal milte hain?",
    type: "chat",
    timestamp: 1700000000,
    getChat: async () => ({ name: "Rahul" }),
  });
  await tick(50);
  assert.deepEqual(client.sent, []);
});

test("after linking, the self check says how many chats it can see", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  client.chats = [
    chat({ name: "Rahul", user: "9194" }),
    chat({ name: "Family", user: "9188", group: true }),
  ];
  client.info = { pushname: "Dhairy", wid: { user: "919462240670" } };
  client.emit("ready");
  await tick(1400);
  const check = wa.status().check;
  assert.equal(check.ok, true);
  assert.equal(check.chats, 2);
  assert.match(wa.line(), /Linked, 2 chats visible/);
});

test("a session that can see nothing says so instead of claiming it works", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  client.chats = [];
  client.info = { pushname: "Dhairy", wid: { user: "919462240670" } };
  client.emit("ready");
  await tick(1400);
  assert.equal(wa.status().check.ok, false);
  assert.match(wa.line(), /cannot see any chats/);
});

test("a chat list that cannot be read says linking failed, with the way out", async () => {
  const { wa, created } = service();
  await wa.start();
  const client = created[0];
  client.getChats = () => Promise.reject(Error("no bridge"));
  client.info = { pushname: "Dhairy", wid: { user: "919462240670" } };
  client.emit("ready");
  await tick(1400);
  assert.equal(wa.status().check.ok, false);
  assert.match(wa.line(), /could not read the chat list/);
  assert.match(wa.line(), /link WhatsApp/);
});
