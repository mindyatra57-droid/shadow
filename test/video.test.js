const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const video = require("../app/video");

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "shadow-video-"));

test("a cut keeps the piece asked for and copies the streams", () => {
  const args = video.cut({ input: "in.mp4", start: 65, duration: 30, output: "out.mp4" });
  assert.deepEqual(args, [
    "-y",
    "-ss",
    "00:01:05.000",
    "-i",
    "in.mp4",
    "-t",
    "00:00:30.000",
    "-c",
    "copy",
    "out.mp4",
  ]);
});

test("a join writes a list file ffmpeg can read, quotes and all", () => {
  const dir = temp();
  const list = path.join(dir, "list.txt");
  const args = video.join({
    inputs: [path.join(dir, "a.mp4"), path.join(dir, "b's.mp4")],
    output: path.join(dir, "out.mp4"),
    listPath: list,
  });
  const body = fs.readFileSync(list, "utf8");
  assert.match(body, /file '/);
  assert.match(body, /b'\\''s\.mp4/);
  assert.equal(args[args.indexOf("-f") + 1], "concat");
});

test("captions are timed one after another, in subtitle format", () => {
  const text = video.srt(["pehla line", "doosra line"], { secondsPerLine: 2 });
  assert.match(text, /1\n00:00:00,000 --> 00:00:02,000\npehla line/);
  assert.match(text, /2\n00:00:02,000 --> 00:00:04,000\ndoosra line/);
});

test("a Windows path in a caption filter is escaped, not read as syntax", () => {
  const dir = temp();
  const srtPath = path.join(dir, "subs.srt");
  const args = video.caption({
    input: path.join(dir, "in.mp4"),
    lines: ["hello"],
    output: path.join(dir, "out.mp4"),
    srtPath,
  });
  const filter = args[args.indexOf("-vf") + 1];
  assert.ok(!/\\\\/.test(filter.split("'")[1]), "no raw backslashes in the path");
  assert.match(filter, /subtitles='/);
  assert.ok(fs.existsSync(srtPath));
});

test("sound replaces or mixes, and says which", () => {
  const replace = video.audio({ input: "in.mp4", sound: "music.mp3", output: "out.mp4" });
  assert.equal(replace[replace.indexOf("-map") + 1], "0:v");
  const mix = video.audio({
    input: "in.mp4",
    sound: "music.mp3",
    output: "out.mp4",
    mode: "mix",
    volume: 0.5,
  });
  assert.ok(mix.includes("-filter_complex"));
  assert.match(mix[mix.indexOf("-filter_complex") + 1], /amix/);
});

test("a reel is cropped to a phone's shape, never stretched", () => {
  const args = video.reel({ input: "in.mp4", output: "reel.mp4", duration: 15 });
  const filter = args[args.indexOf("-vf") + 1];
  assert.match(filter, /scale=1080:1920:force_original_aspect_ratio=increase/);
  assert.match(filter, /crop=1080:1920/);
  assert.ok(args.includes("libx264"));
});

test("a time outside an hour is refused before ffmpeg is started", () => {
  assert.throws(() => video.cut({ input: "a", output: "b", start: 4000 }), /under an hour/);
  assert.throws(() => video.cut({ input: "a", output: "b", duration: -1 }), /under an hour/);
});

test("a missing file list is a sentence, not a crash", async () => {
  const answer = await video.run(["-y", "-i", "nothing.mp4", "out.mp4"], {
    command: "definitely-not-ffmpeg",
  });
  assert.equal(answer.ok, false);
  assert.match(answer.line, /ffmpeg could not do that/);
});

test("a precise cut re-encodes so the cut lands on the exact second", () => {
  const exact = video.cut({ input: "in.mp4", start: 10, duration: 5, output: "out.mp4", precise: true });
  assert.ok(exact.includes("libx264"));
  assert.ok(!exact.includes("copy"));
  const fast = video.cut({ input: "in.mp4", start: 10, duration: 5, output: "out.mp4" });
  assert.deepEqual(fast.slice(-2), ["copy", "out.mp4"]);
});

test("a long caption is wrapped, and its position can be chosen", () => {
  const wrapped = video.wrap("this is a very long caption line that would run off the side of the frame", 20);
  assert.ok(wrapped.split("\n").every((line) => line.length <= 20));
  const dir = temp();
  const args = video.caption({
    input: "in.mp4",
    lines: ["hello there"],
    output: "out.mp4",
    srtPath: path.join(dir, "s.srt"),
    position: "top",
    fontSize: 30,
  });
  const filter = args[args.indexOf("-vf") + 1];
  assert.match(filter, /force_style='Alignment=8,FontSize=30'/);
});

test("a render can be stopped, and its half-made file removed", async () => {
  const dir = temp();
  const output = path.join(dir, "out.mp4");
  fs.writeFileSync(output, "partial");
  const controller2 = new AbortController();
  const pending = video.run(["-y", "5", output], {
    command: "sleep",
    signal: controller2.signal,
    timeout: 30000,
  });
  controller2.abort();
  const stopped = await pending;
  assert.equal(stopped.ok, false);
  assert.equal(stopped.reason, "cancelled");
  assert.equal(fs.existsSync(output), false);
});
