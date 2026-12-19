"use strict";
// One long-lived WhatsApp Web session for Shadow.
//
// Shape of it:
//   start()      -> launches Chrome headless with a saved profile, keeps running
//   linkNow()    -> opens a visible Chrome window so he can scan the QR once
//   unread()     -> chats with unread messages
//   read(name)   -> recent messages of one chat
//   send(name,t) -> one message, rate limited
//
// Everything is local: the session profile and the send log live in the Shadow
// data folder, and nothing is sent anywhere except to WhatsApp itself.
const EventEmitter = require("node:events");
const fs = require("node:fs");
const path = require("node:path");

const lines = require("./lines");
const { paths } = require("./paths");
const { findBrowser } = require("./browser");
const { render } = require("./qr");
const limiter = require("./limiter");

const WINDOWS_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const CHAT_CACHE_MS = 15000;
const MESSAGE_LIMIT = 2000;
const MAX_READ = 50;

// Runs inside the WhatsApp Web page. Only the exact terms button is matched, so
// a random button that happens to sit there is never clicked.
function findConsentBox() {
  const nodes = document.querySelectorAll('button, div[role="button"], a[role="button"]');
  for (const el of nodes) {
    const text = (el.innerText || "").trim().toLowerCase();
    if (text !== "get started") continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const viewport = window.innerHeight || document.documentElement.clientHeight || 0;
    if (viewport && (r.bottom < 0 || r.top > viewport)) continue;
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }
  return null;
}

function defaultClientFactory({ authDir, clientId, browserPath, visible }) {
  const { Client, LocalAuth } = require("whatsapp-web.js");
  const args = [
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-features=Translate,MediaRouter,OptimizationHints",
    "--disable-blink-features=AutomationControlled",
    "--disable-dev-shm-usage",
  ];
  if (process.platform === "linux") args.push("--no-sandbox", "--disable-setuid-sandbox");
  // A real viewport matters: headless defaults to 0x0, and a 0x0 page cannot be
  // measured or clicked.
  args.push(`--window-size=${visible ? "980,760" : "1280,900"}`);
  return new Client({
    authStrategy: new LocalAuth({ clientId, dataPath: authDir }),
    userAgent: WINDOWS_UA,
    authTimeoutMs: 180000,
    takeoverOnConflict: true,
    puppeteer: {
      executablePath: browserPath,
      headless: !visible,
      defaultViewport: null,
      args,
    },
  });
}

class WhatsAppService extends EventEmitter {
  constructor(options = {}) {
    super();
    this.paths = paths(options.dataDir);
    this.authDir = path.join(this.paths.root, "auth");
    this.clientId = options.clientId || "shadow";
    this._createClient = options.createClient || defaultClientFactory;
    this._findBrowser = options.browser || findBrowser;
    this._log = options.logger || (() => {});
    this._now = options.now || Date.now;
    this._limits = options.limits;
    this._acceptTerms = options.acceptTerms === true;
    this._reconnectMs = options.reconnectMs == null ? 15000 : options.reconnectMs;
    this._backgroundSwitchMs = options.backgroundSwitchMs == null ? 4000 : options.backgroundSwitchMs;

    this.state = "idle"; // idle | starting | qr | consent | linked | disconnected | logged_out | error
    this.client = null;
    this.qr = null; // { dataUrl, pngPath, at, attempt }
    this.check = null; // { ok, chats, at, line } from the self check after linking
    this.account = null;
    this.lastError = null;
    this.browserName = null;
    this._visible = false;
    this._stopping = false;
    this._qrCount = 0;
    this._reconnects = 0;
    this._consentTimer = null;
    this._reconnectTimer = null;
    this._chats = null;
    this._chatsAt = 0;
    this._consentNoticed = 0;
  }

  // ---------- lifecycle ----------

  hasSession() {
    return fs.existsSync(path.join(this.authDir, `session-${this.clientId}`, "Default"));
  }

  async start() {
    if (["starting", "qr", "consent", "linked"].includes(this.state)) return this.status();
    return this._launch({ visible: false });
  }

  async linkNow() {
    if (this.state === "linked") return this.status();
    await this._shutdown();
    return this._launch({ visible: true });
  }

  async stop() {
    await this._shutdown();
    this.state = "idle";
  }

  async _shutdown() {
    this._stopping = true;
    clearInterval(this._consentTimer);
    clearTimeout(this._reconnectTimer);
    const client = this.client;
    this.client = null;
    this._chats = null;
    if (client) {
      try {
        await client.destroy();
      } catch (err) {
        this._log("destroy failed", err && err.message);
      }
    }
    this._stopping = false;
  }

  async _launch({ visible }) {
    const browser = this._findBrowser();
    if (!browser) {
      this.state = "error";
      this.lastError = "no_browser";
      this.emit("failure", { reason: "no_browser", line: lines.no_browser });
      return this.status();
    }
    this.browserName = browser.name;
    this._visible = visible;
    this.state = "starting";
    this.lastError = null;
    this._qrCount = 0;
    const client = this._createClient({
      authDir: this.authDir,
      clientId: this.clientId,
      browserPath: browser.path,
      visible,
    });
    this.client = client;
    this._wire(client);
    this.emit("state", this.status());
    const init = client.initialize();
    if (init && typeof init.then === "function") {
      init.then(
        () => this._log("initialize resolved"),
        (err) => this._onInitFailure(err),
      );
    }
    this._watchConsent();
    return this.status();
  }

  _wire(client) {
    client.on("qr", (qr) => this._onQr(qr));
    client.on("ready", () => this._onReady());
    client.on("authenticated", () => this._log("authenticated"));
    client.on("auth_failure", (message) => this._onAuthFailure(message));
    client.on("disconnected", (reason) => this._onDisconnected(reason));
    client.on("message", (message) => this._onMessage(message));
    client.on("change_state", (state) => this._log("connection state", state));
    client.on("loading_screen", (percent) => this._log("loading", percent));
    client.on("error", (err) => this._log("client error", err && err.message));
  }

  // WhatsApp Web now opens on a terms page before it shows a code. In a visible
  // window he clicks it himself. In a headless window nothing can click it, so
  // we say so in one line instead of hanging silently.
  _watchConsent() {
    clearInterval(this._consentTimer);
    const deadline = this._now() + 5 * 60 * 1000;
    this._consentTimer = setInterval(async () => {
      if (this._now() > deadline || !this.client) {
        clearInterval(this._consentTimer);
        return;
      }
      const page = this.client.pupPage;
      if (!page || typeof page.evaluate !== "function") return;
      try {
        const box = await page.evaluate(findConsentBox);
        if (!box) return;
        if (this._visible) {
          // He can click it himself; say it once in a while so he is not stuck.
          if (this._now() - (this._consentNoticed || 0) > 20000) {
            this._consentNoticed = this._now();
            this.emit("needsConsent", { visible: true, line: lines.consent_visible });
          }
          return;
        }
        if (this._acceptTerms) {
          await page.mouse.click(box.x, box.y);
          this._log("clicked Get started");
          return;
        }
        if (this.state !== "consent") {
          this.state = "consent";
          this.emit("needsConsent", { line: lines.consent_needed });
          this.emit("state", this.status());
        }
      } catch (err) {
        this._log("consent check failed", err && err.message);
      }
    }, 2000);
    if (this._consentTimer.unref) this._consentTimer.unref();
  }

  async _onQr(qr) {
    this._qrCount += 1;
    try {
      const image = await render(qr, this.paths.qr);
      // The raw string stays in memory only: it is the pairing code itself.
      this.qr = { ...image, raw: qr, at: this._now(), attempt: this._qrCount };
    } catch (err) {
      this.qr = { dataUrl: null, pngPath: null, at: this._now(), attempt: this._qrCount };
      this._log("qr render failed", err && err.message);
    }
    this.state = "qr";
    this.emit("qr", {
      ...this.qr,
      line: this._qrCount > 1 ? lines.qr_expired : lines.qr_ready,
    });
    this.emit("state", this.status());
  }

  // Right after pairing, look at the chat list once and say what it can see.
  // "Linked" on its own proves a scan, not a working session; this proves the
  // session can read, in one line, ten seconds after the code was scanned.
  async selfCheck() {
    if (this.state !== "linked") {
      this.check = { ok: false, chats: 0, line: lines.not_linked };
      return this.check;
    }
    try {
      const chats = await this._chatList(true);
      const count = chats.filter(
        (chat) => chat.id && chat.id._serialized !== "status@broadcast",
      ).length;
      this.check = {
        ok: count > 0,
        chats: count,
        at: this._now(),
        line:
          count > 0
            ? lines.linked_ok(count)
            : lines.linked_empty,
      };
    } catch (err) {
      this._log("self check failed", err && err.message);
      this.check = { ok: false, chats: 0, at: this._now(), line: lines.check_failed };
    }
    this.emit("checked", this.check);
    this.emit("state", this.status());
    return this.check;
  }

  _onReady() {
    this.state = "linked";
    this._reconnects = 0;
    const info = this.client && this.client.info;
    this.account = info
      ? { name: info.pushname || "", phone: (info.wid && info.wid.user) || "", platform: info.platform || "" }
      : null;
    this.qr = null;
    clearInterval(this._consentTimer);
    this.emit("ready", { account: this.account, line: lines.linked });
    this.emit("state", this.status());
    // A moment for WhatsApp Web to hand over the chats, then say what it sees.
    setTimeout(() => {
      this.selfCheck().catch(() => {});
    }, 1200);
    this._switchToBackground();
  }

  // He linked in a visible window; that window has done its job. Move to the
  // headless one so nothing sits on his screen while he works.
  async _switchToBackground() {
    if (!this._visible) return;
    await new Promise((resolve) => setTimeout(resolve, this._backgroundSwitchMs));
    if (this.state !== "linked") return;
    try {
      await this._shutdown();
      await this._launch({ visible: false });
    } catch (err) {
      this._log("switch to background failed", err && err.message);
    }
  }

  _onAuthFailure(message) {
    this.lastError = "auth_failure";
    this.state = "logged_out";
    this.emit("failure", { reason: "auth_failure", message: String(message || ""), line: lines.logged_out });
  }

  _onDisconnected(reason) {
    if (this._stopping) return;
    const why = String(reason || "");
    if (why === "LOGOUT") {
      this.state = "logged_out";
      this.lastError = "logged_out";
      this.emit("failure", { reason: "logged_out", line: lines.logged_out });
      return;
    }
    this.state = "disconnected";
    this.emit("failure", { reason: "disconnected", line: lines.disconnected });
    if (this._reconnects >= 2) {
      this.state = "error";
      this.lastError = "disconnected";
      return;
    }
    this._reconnects += 1;
    clearTimeout(this._reconnectTimer);
    this._reconnectTimer = setTimeout(() => {
      this._shutdown().then(() => this._launch({ visible: false }));
    }, this._reconnectMs);
    if (this._reconnectTimer.unref) this._reconnectTimer.unref();
  }

  async _onInitFailure(err) {
    const text = String((err && err.message) || err || "");
    this._log("initialize failed", text);
    const client = this.client;
    this.client = null;
    if (client) {
      try {
        await client.destroy();
      } catch {}
    }
    clearInterval(this._consentTimer);
    if (this._qrCount > 0) {
      this.state = "error";
      this.lastError = "qr_timeout";
      this.emit("failure", {
        reason: "qr_timeout",
        line: "The code timed out before it was scanned. Say \"link WhatsApp\" and I will show a fresh one.",
      });
    } else if (this.state === "consent") {
      return; // already reported, waiting for him to click
    } else {
      this.state = "error";
      this.lastError = "load_failed";
      this.emit("failure", { reason: "load_failed", line: lines.load_failed });
    }
  }

  // ---------- reading ----------

  async _chatList(force = false) {
    if (!this.client || this.state !== "linked") throw new Error("not_linked");
    const fresh = force || !this._chats || this._now() - this._chatsAt > CHAT_CACHE_MS;
    if (fresh) {
      this._chats = await this.client.getChats();
      this._chatsAt = this._now();
    }
    return this._chats || [];
  }

  async unread() {
    const chats = await this._chatList();
    const rows = chats
      .filter((chat) => (chat.unreadCount || 0) > 0 && chat.id && chat.id._serialized !== "status@broadcast")
      .map((chat) => ({
        id: chat.id._serialized,
        name: chat.name || chat.formattedTitle || chat.id.user || "Unknown",
        isGroup: !!chat.isGroup,
        unread: chat.unreadCount || 0,
        preview: (chat.lastMessage && chat.lastMessage.body) || "",
        at: (chat.lastMessage && chat.lastMessage.timestamp) || chat.timestamp || 0,
      }))
      .sort((a, b) => b.at - a.at);
    return rows;
  }

  // "rahul", "Rahul Sharma", "+91 94622 40670" all resolve. Ambiguity is
  // reported, never guessed, because a wrong chat means the wrong person.
  async resolve(name) {
    const chats = await this._chatList();
    const wanted = String(name || "").trim().toLowerCase();
    const digits = wanted.replace(/\D/g, "");
    if (!wanted) return { matches: [] };
    const scored = [];
    for (const chat of chats) {
      if (!chat.id || chat.id._serialized === "status@broadcast") continue;
      const title = String(chat.name || chat.formattedTitle || "").trim();
      const lower = title.toLowerCase();
      const idDigits = String(chat.id.user || "").replace(/\D/g, "");
      let score = 0;
      if (lower === wanted) score = 4;
      else if (idDigits && digits && idDigits === digits) score = 4;
      else if (lower.startsWith(wanted)) score = 3;
      else if (lower.includes(wanted)) score = 2;
      else if (digits.length >= 6 && idDigits.includes(digits)) score = 2;
      if (score) scored.push({ chat, score, title });
    }
    scored.sort((a, b) => b.score - a.score || (b.chat.timestamp || 0) - (a.chat.timestamp || 0));
    const best = scored.length ? scored[0].score : 0;
    const top = scored.filter((row) => row.score === best);
    return { matches: top.map((row) => row.chat), names: top.map((row) => row.title), all: scored.length };
  }

  async read(name, limit = 10) {
    const size = Math.max(1, Math.min(MAX_READ, Number(limit) || 10));
    const { matches, names } = await this.resolve(name);
    if (!matches.length) {
      return { ok: false, reason: "not_found", line: lines.chat_not_found(name), candidates: await this._suggest(name) };
    }
    if (matches.length > 1) {
      return { ok: false, reason: "ambiguous", line: lines.chat_ambiguous(name), candidates: names.slice(0, 5) };
    }
    const chat = matches[0];
    const messages = await chat.fetchMessages({ limit: size });
    const rows = messages.map((msg) => ({
      from: msg.fromMe ? "you" : (msg._data && msg._data.notifyName) || chat.name || "them",
      body: msg.body || (msg.hasMedia ? "[media]" : ""),
      at: msg.timestamp ? msg.timestamp * 1000 : 0,
      me: !!msg.fromMe,
    }));
    return { ok: true, chat: chat.name, isGroup: !!chat.isGroup, messages: rows };
  }

  async _suggest(name) {
    const chats = await this._chatList();
    const wanted = String(name || "").toLowerCase().slice(0, 3);
    return chats
      .filter((chat) => chat.name && chat.name.toLowerCase().includes(wanted))
      .slice(0, 5)
      .map((chat) => chat.name);
  }

  // ---------- sending ----------

  async send(name, text) {
    const body = String(text == null ? "" : text).trim();
    if (!body) return { ok: false, reason: "empty", line: lines.empty_text };
    if (body.length > MESSAGE_LIMIT) {
      return { ok: false, reason: "too_long", line: `That message is ${body.length} characters. Keep it under ${MESSAGE_LIMIT}.` };
    }
    if (!this.client || this.state !== "linked") {
      return { ok: false, reason: "not_linked", line: lines.not_linked_send };
    }
    const { matches, names } = await this.resolve(name);
    if (!matches.length) {
      return { ok: false, reason: "not_found", line: lines.chat_not_found(name), candidates: await this._suggest(name) };
    }
    if (matches.length > 1) {
      return { ok: false, reason: "ambiguous", line: lines.chat_ambiguous(name), candidates: names.slice(0, 5) };
    }
    const chat = matches[0];
    const chatId = chat.id._serialized;
    const state = limiter.readState(this.paths.state);
    const verdict = limiter.check(state, { chatId, text: body, now: this._now() }, this._limits);
    if (!verdict.allowed) {
      return { ok: false, reason: verdict.reason, waitMs: verdict.waitMs, line: verdict.line };
    }
    const sent = await this.client.sendMessage(chatId, body);
    limiter.writeState(this.paths.state, limiter.record(state, { chatId, text: body, now: this._now() }));
    this._chats = null; // unread counts just changed
    return {
      ok: true,
      chat: chat.name || chatId,
      id: sent && sent.id ? sent.id._serialized : null,
      line: lines.sent(chat.name || chatId),
    };
  }

  // ---------- events ----------

  async _onMessage(message) {
    if (!message || message.fromMe) return;
    if (!message.from || message.from === "status@broadcast") return;
    if (["e2e_notification", "notification", "call_log"].includes(message.type)) return;
    let chatName = "";
    try {
      const chat = await message.getChat();
      chatName = chat && chat.name ? chat.name : "";
    } catch {}
    this._chats = null;
    this.emit("message", {
      chatId: message.from,
      chat: chatName,
      from: (message._data && message._data.notifyName) || chatName || message.from,
      body: message.body || (message.hasMedia ? "[media]" : ""),
      at: message.timestamp ? message.timestamp * 1000 : this._now(),
      isGroup: String(message.from).endsWith("@g.us"),
    });
  }

  // ---------- status ----------

  line() {
    if (this.state === "linked" && this.check) return this.check.line;
    switch (this.state) {
      case "linked":
        return lines.linked;
      case "qr":
        return this._qrCount > 1 ? lines.qr_expired : lines.qr_ready;
      case "consent":
        return lines.consent_needed;
      case "starting":
        return "Connecting to WhatsApp.";
      case "disconnected":
        return lines.disconnected;
      case "logged_out":
        return lines.logged_out;
      case "error":
        return lines[this.lastError] || lines.load_failed;
      default:
        return this.hasSession() ? lines.linking : lines.not_linked;
    }
  }

  status() {
    return {
      state: this.state,
      linked: this.state === "linked",
      account: this.account,
      browser: this.browserName,
      qr: this.qr ? { pngPath: this.qr.pngPath, at: this.qr.at, attempt: this.qr.attempt } : null,
      hasSession: this.hasSession(),
      check: this.check,
      line: this.line(),
    };
  }
}

module.exports = { WhatsAppService, findConsentBox, WINDOWS_UA, MAX_READ, MESSAGE_LIMIT };
