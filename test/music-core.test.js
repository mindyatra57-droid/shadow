const test = require("node:test");
const assert = require("node:assert/strict");

const music = require("../app/music-core");

test("a file name becomes an artist and a title", () => {
  assert.deepEqual(music.parseName("C:\\Music\\Arijit Singh - Tum Hi Ho.mp3"), {
    artist: "Arijit Singh",
    title: "Tum Hi Ho",
  });
  assert.deepEqual(music.parseName("/music/03 - Kesariya.flac"), {
    artist: "",
    title: "Kesariya",
  });
  assert.deepEqual(music.parseName("Untitled.wav"), { artist: "", title: "Untitled" });
  assert.deepEqual(music.parseName("A - B - C.ogg"), { artist: "A", title: "B - C" });
});

test("only audio files are kept, and nothing is listed twice", () => {
  const files = ["a.mp3", "b.MP3", "notes.txt", "c.flac", "cover.jpg", "a.mp3"];
  const tracks = music.library(files);
  // "a.mp3" twice is one song; "b.MP3" is a different file, whatever its case.
  assert.equal(tracks.length, 3);
  assert.deepEqual(tracks.map((item) => item.file).sort(), ["a.mp3", "b.MP3", "c.flac"]);
});

test("the library is sorted by title, not by file order", () => {
  const tracks = music.library(["Zara - B.mp3", "Aarav - A.mp3", "Mira - C.mp3"]);
  assert.deepEqual(tracks.map((item) => item.title), ["A", "B", "C"]);
});

test("a search finds by title or artist, every word counted", () => {
  const tracks = music.library(["Arijit - Kesariya.mp3", "Shreya - Sun Raha.mp3"]);
  assert.equal(music.search(tracks, "kesariya").length, 1);
  assert.equal(music.search(tracks, "arijit kesariya").length, 1);
  assert.equal(music.search(tracks, "arijit sun").length, 0);
  assert.equal(music.search(tracks, "").length, 2);
});

test("a playlist holds each song once and says what it added", () => {
  const list = music.makePlaylist("Chill", ["a", "b", "a"]);
  assert.deepEqual(list.tracks, ["a", "b"]);
  const added = music.addToPlaylist(list, ["b", "c"]);
  assert.deepEqual(added, ["c"]);
  assert.deepEqual(list.tracks, ["a", "b", "c"]);
  assert.equal(music.removeFromPlaylist(list, "b"), true);
  assert.deepEqual(list.tracks, ["a", "c"]);
  assert.equal(music.removeFromPlaylist(list, "zzz"), false);
});

test("everything showing becomes the queue, in the playlist's order", () => {
  const tracks = music.library(["a - one.mp3", "b - two.mp3"]);
  const byId = new Map(tracks.map((item) => [item.id, item]));
  const list = music.makePlaylist("Mix", ["b - two.mp3", "a - one.mp3", "missing.mp3"]);
  const queue = music.allShowing(list, byId);
  assert.deepEqual(queue.map((item) => item.title), ["two", "one"]);
});

test("shuffle is stable for one seed and different for another", () => {
  const tracks = music.library(
    Array.from({ length: 10 }, (_, index) => "artist - song" + index + ".mp3"),
  );
  const one = music.order(tracks, { shuffle: true, seed: 7 }).map((item) => item.id);
  const again = music.order(tracks, { shuffle: true, seed: 7 }).map((item) => item.id);
  const other = music.order(tracks, { shuffle: true, seed: 8 }).map((item) => item.id);
  assert.deepEqual(one, again);
  assert.notDeepEqual(one, other);
  assert.deepEqual(music.order(tracks).map((item) => item.id), tracks.map((item) => item.id));
});

test("next and previous wrap, stop, or repeat one, as asked", () => {
  const queue = ["a", "b", "c"];
  assert.deepEqual(music.step(queue, 0, 1), { index: 1, stopped: false });
  assert.deepEqual(music.step(queue, 2, 1), { index: 0, stopped: false });
  assert.deepEqual(music.step(queue, 2, 1, { repeat: "off" }), { index: 2, stopped: true });
  assert.deepEqual(music.step(queue, 2, 1, { repeat: "one" }), { index: 2, stopped: false });
  assert.deepEqual(music.step(queue, 0, -1), { index: 2, stopped: false });
  assert.deepEqual(music.step([], 0, 1), { index: -1, stopped: true });
});

test("times read as minutes and seconds", () => {
  assert.equal(music.formatTime(0), "0:00");
  assert.equal(music.formatTime(9), "0:09");
  assert.equal(music.formatTime(185), "3:05");
  assert.equal(music.formatTime(-4), "0:00");
});

test("an album plays in track order, not alphabetical order", () => {
  const music = require("../app/music-core");
  const lib = music.library([
    "/m/01 - A - One.mp3",
    "/m/02 - B - Two.mp3",
    "/m/03 - C - Three.mp3",
  ]);
  assert.deepEqual(lib.map((t) => t.title), ["One", "Two", "Three"]);
});

test("a song whose name holds #, ? or % still points at the file", () => {
  const { fileUrl } = require("../app/music-core");
  // encodeURI left these alone, so the audio element looked for "Song%20"
  // and treated the rest of the name as a fragment.
  assert.equal(
    fileUrl("C:\\Music\\Song #1.mp3"),
    "file://C:/Music/Song%20%231.mp3",
  );
  assert.equal(fileUrl("/home/x/Why?.mp3"), "file:///home/x/Why%3F.mp3");
  assert.equal(fileUrl("/home/x/100%.mp3"), "file:///home/x/100%25.mp3");
  assert.equal(fileUrl("/home/x/plain.mp3"), "file:///home/x/plain.mp3");
});
