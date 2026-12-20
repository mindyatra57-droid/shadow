// Adds a folder of real files, searches, makes a playlist from what is showing,
// plays, and photographs the window.
// Run: xvfb-run -a node_modules/.bin/electron scripts/check-music.js
const { app } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

app.commandLine.appendSwitch("no-sandbox");
app.disableHardwareAcceleration();

const out = process.env.MUSIC_OUT || "/tmp/music";
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// A real, tiny WAV so playback has something to open.
function wav(seconds = 1, hz = 440) {
  const rate = 8000;
  const samples = rate * seconds;
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++)
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 8000), i * 2);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

app.whenReady().then(async () => {
  const folder = path.join(os.tmpdir(), "shadow-music-fixture");
  fs.mkdirSync(path.join(folder, "album"), { recursive: true });
  const names = [
    "Arijit Singh - Kesariya.wav",
    "Arijit Singh - Tum Hi Ho.wav",
    "Shreya Ghoshal - Sun Raha Hai.wav",
    "album/03 - Raabta.wav",
    "album/not-a-song.txt",
  ];
  for (const name of names) {
    const target = path.join(folder, name);
    if (name.endsWith(".wav")) fs.writeFileSync(target, wav(1, 300 + name.length));
    else fs.writeFileSync(target, "not audio");
  }
  const music = require("../app/music-window");
  try {
    // The app's own store, pointed at the fixture.
    await music.writeStore({
      folders: [folder],
      playlists: [],
      shuffle: false,
      repeat: "all",
      volume: 0.8,
      view: { kind: "all", name: "" },
    });
    music.open();
    for (let i = 0; i < 40; i++) {
      try {
        await music.state();
        break;
      } catch {
        await wait(250);
      }
    }
    await wait(600);
    console.log("library:", JSON.stringify(await music.state()));
    console.log("search:", JSON.stringify(await music.apply({ act: "search", text: "arijit" })));
    console.log("save view:", JSON.stringify(await music.apply({ act: "makePlaylist", name: "Arijit", fromShowing: true })));
    console.log("view:", JSON.stringify(await music.apply({ act: "view", text: "Arijit" })));
    console.log("play:", JSON.stringify(await music.apply({ act: "play" })));
    await wait(700);
    console.log("state:", JSON.stringify(await music.state()));
    // The name is asked for in the window, not by a browser prompt.
    const asked = await music.apply({ act: "makePlaylist", name: "Study", fromShowing: false });
    console.log("named playlist:", JSON.stringify(asked));
    await wait(200);
    const shot = await music.capture();
    fs.writeFileSync(path.join(out, "music.png"), shot);
    console.log("shot bytes:", shot.length);
  } catch (error) {
    console.error("FAILED:", error && error.stack ? error.stack : error);
    process.exitCode = 1;
  } finally {
    setTimeout(() => app.quit(), 400);
  }
});
