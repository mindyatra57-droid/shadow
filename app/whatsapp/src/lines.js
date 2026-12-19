"use strict";
// Every message this module says to the user. One plain line each, no jargon,
// and always the next action, because the failure it describes is one he has to
// fix on his phone or in one click.
const lines = {
  not_linked:
    "WhatsApp is not linked yet. Say \"link WhatsApp\" and I will open the window; you scan the code once with your phone.",
  no_browser:
    "WhatsApp needs Chrome or Edge on this PC and I could not find either. Install Chrome, then say \"link WhatsApp\" again.",
  linking:
    "Opening WhatsApp Web. On your phone: WhatsApp, Settings, Linked devices, Link a device, then point the camera at the code.",
  qr_ready:
    "The code is on screen. On your phone: WhatsApp, Settings, Linked devices, Link a device, then scan it.",
  qr_expired:
    "That code timed out. A fresh one is on screen now, scan the new one.",
  consent_needed:
    "WhatsApp is showing its Get started button before the code. Say \"link WhatsApp\" and I will open the window so you can click it once.",
  consent_visible:
    "Click Get started once in the WhatsApp window, then scan the code with your phone.",
  linked: "WhatsApp is linked and listening.",
  linked_ok: (count) =>
    `Linked, ${count} chat${count === 1 ? "" : "s"} visible. I can read them and send one message at a time when you ask.`,
  linked_empty:
    "Linked, but I cannot see any chats yet. That usually means WhatsApp is still loading; ask me for unread messages in a minute.",
  check_failed:
    "Linked, but I could not read the chat list. Ask me for unread messages once; if it still fails, say \"link WhatsApp\" and scan again.",
  load_failed:
    "WhatsApp Web did not load. Check the internet, then say \"link WhatsApp\" again.",
  logged_out:
    "WhatsApp was unlinked from your phone, so I cannot read or send. Say \"link WhatsApp\" and scan the new code once.",
  disconnected:
    "The WhatsApp session dropped. I am reconnecting; if it does not come back in a minute, say \"link WhatsApp\".",
  crashed:
    "The WhatsApp browser closed. I am opening it again; if it keeps closing, say \"link WhatsApp\".",
  no_chats: "No chats with unread messages.",
  chat_not_found: (name) => `I could not find a chat called ${name}.`,
  chat_ambiguous: (name) => `More than one chat matches ${name}. Which one?`,
  not_linked_send: "I cannot send yet: WhatsApp is not linked. Say \"link WhatsApp\" and scan the code once.",
  sent: (chat) => `Sent to ${chat}.`,
  empty_text: "There was nothing to send.",
};

module.exports = lines;
