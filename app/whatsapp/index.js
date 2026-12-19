"use strict";
// Shadow's WhatsApp hands. One service per app, started once, kept running.
//
//   const { getService } = require("./whatsapp");
//   const wa = getService({ dataDir });   // Shadow data folder
//   await wa.start();                     // background, headless
//   wa.on("message", (m) => ...)          // incoming message, for voice notices
//   wa.on("qr", (q) => ...)               // q.pngPath + q.line to show him
//   await wa.unread(); await wa.read("Rahul"); await wa.send("Rahul", "ok");
const { WhatsAppService } = require("./src/service");
const action = require("./src/action");

let shared = null;

function getService(options = {}) {
  if (!shared) shared = new WhatsAppService(options);
  return shared;
}

function resetService() {
  shared = null;
}

module.exports = { WhatsAppService, getService, resetService, action };
