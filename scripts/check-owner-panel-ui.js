// The panel really opens, really reads through its preload, and really draws
// the records. Run under Electron with xvfb.
const { app, ipcMain } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const panel = require("../app/owner-panel");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-panel-ui-"));
const sample = {
  version: "1.5.0",
  devices: [{ id: "abcdef123456", version: "1.5.0", firstSeen: new Date().toISOString(), lastSeen: new Date().toISOString(), runs: 3 }],
  attempts: [{ at: new Date().toISOString(), ok: false }, { at: new Date().toISOString(), ok: true }],
  errors: [{ at: new Date().toISOString(), kind: "uncaught", text: "shouldRearm is not defined" }],
  health: { errors24h: 1, gateWrong: 1, memoryUsedMb: 210, diskFreeMb: 41000 },
  backups: [{ at: new Date().toISOString(), name: "shadow-x.enc", bytes: 512 }],
  tokens: ["GitHub"],
  tokensAvailable: true,
  abilities: ["morning brief"],
};
ipcMain.handle("ownerPanel:read", () => sample);

app.whenReady().then(async () => {
  panel.open({ read: () => sample });
  const win = panel.window();
  await new Promise((done) => win.webContents.once("did-finish-load", done));
  await new Promise((done) => setTimeout(done, 1500));
  const text = await win.webContents.executeJavaScript("document.body.innerText");
  const shot = await win.webContents.capturePage();
  // A folder this check can count on, rather than one that happens to exist
  // on the machine it was written on.
  const file = path.join(os.tmpdir(), "owner-panel.png");
  fs.writeFileSync(file, shot.toPNG());
  console.log("AUDIT-JSON " + JSON.stringify({
    file,
    bytes: fs.statSync(file).size,
    hasDevice: /abcdef12/.test(text),
    hasGate: /wrong/.test(text) && /right/.test(text),
    hasError: /shouldRearm is not defined/.test(text),
    hasHealth: /41000/.test(text),
    hasTokens: /GitHub/.test(text),
    hasAbilities: /morning brief/.test(text),
    hasBackup: /shadow-x\.enc/.test(text),
    hasPrivacy: /no messages, no chats, no files/.test(text),
  }));
  app.quit();
});
