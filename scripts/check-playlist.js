// A folder of songs handed over, saved as a playlist, then played by "play kar".
const { app } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

app.commandLine.appendSwitch("no-sandbox");
app.disableHardwareAcceleration();
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "shadow-playlist-")));

const music = require("../app/music-window");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-folder-"));
  fs.writeFileSync(path.join(dir, "01 - Arijit Singh - Kesariya.wav"), wav(1, 440));
  fs.writeFileSync(path.join(dir, "02 - Arijit Singh - Tum Hi Ho.wav"), wav(1, 523));
  fs.writeFileSync(path.join(dir, "notes.txt"), "not a song");

  music.open();
  await wait(1500);
  const made = await music.setPlaylist("Chalees", dir);
  await wait(400);
  const state = await music.state();
  const played = await music.apply({ act: "play" });
  await wait(600);
  const after = await music.state();
  console.log(
    "AUDIT-JSON " +
      JSON.stringify({
        made,
        playlist: state.playlists.map((one) => one.name + ":" + one.songs),
        view: state.view,
        songs: state.songs,
        played: played && played.ok,
        playing: after.playing,
        now: after.now && after.now.title,
      }),
  );
  app.exit(0);
});
