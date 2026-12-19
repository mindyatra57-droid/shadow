"use strict";
const EventEmitter = require("node:events");

function chat({ name, user, unread = 0, group = false, at = 1700000000000, preview = "", messages = [] }) {
  return {
    id: { _serialized: `${user}@c.us`, user },
    name,
    formattedTitle: name,
    isGroup: group,
    unreadCount: unread,
    timestamp: at,
    lastMessage: preview ? { body: preview, timestamp: at } : null,
    async fetchMessages({ limit }) {
      return messages.slice(-limit).map((m) => ({
        id: { _serialized: "m" + Math.random() },
        body: m.body,
        fromMe: !!m.me,
        timestamp: Math.floor(m.at / 1000),
        hasMedia: false,
        type: "chat",
        _data: { notifyName: m.from },
      }));
    },
  };
}

class FakeClient extends EventEmitter {
  constructor(options) {
    super();
    this.options = options;
    this.pupPage = null;
    this.info = null;
    this.chats = [];
    this.sent = [];
    this.destroyed = false;
  }
  initialize() {
    this.init = new Promise((resolve, reject) => {
      this._resolve = resolve;
      this._reject = reject;
    });
    return this.init;
  }
  destroy() {
    this.destroyed = true;
    return Promise.resolve();
  }
  getChats() {
    return Promise.resolve(this.chats);
  }
  sendMessage(id, text) {
    this.sent.push({ id, text });
    return Promise.resolve({ id: { _serialized: "sent-" + this.sent.length } });
  }
}

function factory(created = []) {
  return (options) => {
    const client = new FakeClient(options);
    created.push(client);
    return client;
  };
}

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = { FakeClient, chat, factory, tick };
