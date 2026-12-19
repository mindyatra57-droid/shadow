"use strict";
// The QR code is the whole linking step. Shadow shows the image, and the same
// string is printed as blocks so the CLI works with no UI at all.
const fs = require("node:fs");
const QRCode = require("qrcode");

async function render(qr, file) {
  const dataUrl = await QRCode.toDataURL(qr, { margin: 1, width: 384, errorCorrectionLevel: "M" });
  fs.writeFileSync(file, Buffer.from(dataUrl.split(",")[1], "base64"));
  return { dataUrl, pngPath: file };
}

async function ascii(qr) {
  return QRCode.toString(qr, { type: "terminal", small: true });
}

module.exports = { render, ascii };
