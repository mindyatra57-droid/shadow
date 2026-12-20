// Every op the drawing app and the music app claim to accept, driven once.
const { app } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
app.commandLine.appendSwitch("no-sandbox");
app.disableHardwareAcceleration();
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "shadow-audit-")));
const studio = require("../app/studio");
const music = require("../app/music-window");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [];
const note = (n, g) => out.push([n, g]);

app.whenReady().then(async () => {
  studio.open();
  await wait(1500);
  note("paint stroke", await studio.apply({ act: "stroke", points: [{ x: 10, y: 10 }, { x: 200, y: 200 }], colour: "#ff0000", size: 12 }));
  note("paint undo", await studio.apply({ act: "undo" }));
  note("paint redo", await studio.apply({ act: "redo" }));
  note("paint erase", await studio.apply({ act: "erase", points: [{ x: 50, y: 50 }, { x: 60, y: 60 }] }));
  note("paint mode watercolour", await studio.apply({ act: "mode", mode: "watercolour" }));
  note("paint fill", await studio.apply({ act: "fill", x: 5, y: 5, colour: "#00ff00" }));
  note("paint clear", await studio.apply({ act: "clear" }));
  note("paint state after clear", await studio.state());

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-audit-music-"));
  const wav = path.join(dir, "A - One.wav");
  fs.writeFileSync(wav, Buffer.alloc(44 + 8000));
  music.open();
  await wait(1500);
  note("music scan", await music.scan(dir));
  note("music play", await music.apply({ act: "play" }));
  note("music pause", await music.apply({ act: "pause" }));
  note("music next", await music.apply({ act: "next" }));
  note("music prev", await music.apply({ act: "prev" }));
  note("music shuffle", await music.apply({ act: "shuffle" }));
  note("music repeat one", await music.apply({ act: "repeat", text: "one" }));
  note("music volume", await music.apply({ act: "volume", volume: 0.3 }));
  note("music view all", await music.apply({ act: "view", text: "all" }));
  note("music state", await music.state());
  console.log("AUDIT-JSON " + JSON.stringify(out));
  app.exit(0);
});
