#!/usr/bin/env node
"use strict";
// Standalone use, no Shadow needed. Handy for testing on his PC:
//   node src/cli.js status
//   node src/cli.js link
//   node src/cli.js unread
//   node src/cli.js read "Rahul"
//   node src/cli.js send "Rahul" "haan bhai, kal milte hai"
const { getService } = require("../index");
const { ascii } = require("./qr");
const action = require("./action");

async function main() {
  const [op = "status", ...rest] = process.argv.slice(2);
  const service = getService();
  service.on("qr", async (qr) => {
    process.stdout.write((await ascii(qr.dataUrl ? qr : "")) || "");
  });
  if (op === "link") {
    service.on("qr", (qr) => console.log("\n" + qr.line));
    service.on("ready", (event) => {
      console.log(event.line);
      process.exit(0);
    });
    service.on("failure", (event) => console.log(event.line));
    await service.linkNow();
    console.log(service.line());
    return;
  }
  await service.start();
  const result = await action.run(
    {
      op,
      chat: rest[0],
      text: rest.slice(1).join(" ") || undefined,
    },
    service,
  );
  console.log(result.text);
  await service.stop();
  process.exit(result.error ? 1 : 0);
}

main().catch((err) => {
  console.error(err && err.message);
  process.exit(1);
});
