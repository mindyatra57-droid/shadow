// Animation with ffmpeg: movement, transitions and text that moves.
//
// This is the honest route to a CapCut-style result: no automating another
// app's buttons, just filters that produce real animated video. Each function
// returns an argument list so the exact command can be tested without ffmpeg.
const path = require("node:path");

const MAX_SECONDS = 600;

function seconds(value, name = "the length") {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_SECONDS)
    throw Error("Give " + name + " in seconds, under ten minutes.");
  return n;
}

// Text inside a filter has to survive ffmpeg's own escaping: colons end an
// option, commas end a filter, and a backslash is an escape itself.
function escapeFilterText(text) {
  return String(text == null ? "" : text)
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/,/g, "\\,")
    .replace(/%/g, "\\%")
    .replace(/\n/g, " ");
}

// A still that drifts: from one zoom to another, over the length asked for.
// This is the Ken Burns move, and it is what makes a photo look filmed.
function kenBurns({ input, output, seconds: length, from = 1, to = 1.15, fps = 30 }) {
  if (!input || !output) throw Error("A move needs an input and an output.");
  const total = seconds(length);
  const start = Number(from) > 0 ? Number(from) : 1;
  const end = Number(to) > 0 ? Number(to) : 1.1;
  const frames = Math.max(1, Math.round(total * fps));
  // The zoom is counted from the start it was given, not from 1: the old
  // expression added a step to whatever zoom the filter already had, so the
  // picture always began at 1 and `from` only changed how fast it grew. A move
  // asked to start at 1.5 began at 1, and one asked to stay at 1.5 did not
  // move at all.
  const step = (end - start) / frames;
  return [
    "-y",
    "-loop",
    "1",
    "-i",
    input,
    "-t",
    String(total),
    "-vf",
    "scale=1920:-2,zoompan=z='min(" +
      start.toFixed(6) +
      "+" +
      step.toFixed(6) +
      "*on,4)':d=" +
      frames +
      ":s=1920x1080:fps=" +
      fps +
      ",format=yuv420p",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "23",
    output,
  ];
}

// Pictures one after another, each with a soft cross-fade into the next.
function slideshow({ inputs, output, perImage = 3, transition = 0.6, fps = 30 }) {
  if (!Array.isArray(inputs) || inputs.length < 2)
    throw Error("A slideshow needs at least two pictures.");
  if (!output) throw Error("A slideshow needs an output file.");
  const each = seconds(perImage, "the time per picture");
  const fade = Math.min(Number(transition) || 0.6, each / 2);
  const args = ["-y"];
  for (const file of inputs) args.push("-loop", "1", "-t", String(each), "-i", file);
  const steps = [];
  let previous = "0:v";
  for (let i = 1; i < inputs.length; i++) {
    const next = "v" + i;
    steps.push(
      "[" +
        previous +
        "][" +
        i +
        ":v]xfade=transition=fade:duration=" +
        fade +
        ":offset=" +
        (each - fade) * i +
        "[" +
        next +
        "]",
    );
    previous = next;
  }
  args.push(
    "-filter_complex",
    steps.join(";") + ";" + "[" + previous + "]format=yuv420p[v]",
    "-map",
    "[v]",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "23",
    "-r",
    String(fps),
    output,
  );
  return args;
}

// A line of text that slides in, holds, and slides out again.
function movingText({
  input,
  output,
  text,
  from = "left",
  seconds: length,
  size = 48,
  color = "white",
}) {
  if (!input || !output) throw Error("Moving text needs an input and an output.");
  const body = escapeFilterText(text);
  if (!body.trim()) throw Error("Moving text needs the words.");
  const total = seconds(length || 4);
  const enter = Math.min(0.8, total / 3);
  const travel =
    from === "right"
      ? "w-mod(t*" + (1280 / enter).toFixed(0) + ",w+tw)-tw"
      : from === "bottom"
        ? "h-mod(t*" + (720 / enter).toFixed(0) + ",h+th)-th"
        : "-tw+mod(t*" + (1280 / enter).toFixed(0) + ",w+tw)";
  const x = from === "bottom" ? "(w-tw)/2" : travel;
  const y =
    from === "bottom"
      ? travel
      : from === "top"
        ? "-th+mod(t*" + (720 / enter).toFixed(0) + ",h+th)"
        : "(h-th)/2";
  return [
    "-y",
    "-i",
    input,
    "-vf",
    "drawtext=text='" +
      body +
      "':fontcolor=" +
      color +
      ":fontsize=" +
      size +
      ":x=" +
      x +
      ":y=" +
      y +
      ":enable='between(t,0," +
      total +
      ")'",
    "-c:a",
    "copy",
    output,
  ];
}

// Fade up at the start and down at the end, so a clip does not cut in cold.
function fade({ input, output, seconds: length, in: fadeIn = 0.5, out: fadeOut = 0.5 }) {
  if (!input || !output) throw Error("A fade needs an input and an output.");
  const total = seconds(length);
  const filters = [
    "fade=t=in:st=0:d=" + Math.min(Number(fadeIn) || 0.5, total / 2),
    "fade=t=out:st=" + Math.max(0, total - (Number(fadeOut) || 0.5)) + ":d=" + (Number(fadeOut) || 0.5),
  ];
  return [
    "-y",
    "-i",
    input,
    "-vf",
    filters.join(","),
    "-c:a",
    "copy",
    output,
  ];
}

// A reel from a folder of photos: each one held for the time asked, in the
// order given, cropped to a phone's shape, with an optional line of text and an
// optional music bed. The concat list is the reliable way to do this for any
// number of pictures: a chain of cross-fades gets slower and flakier the longer
// the list, and this stays one pass.
// What ffmpeg can read without a plugin on a normal Windows install. HEIC is
// deliberately absent: Windows lists it as a photo but ffmpeg cannot decode it,
// and a reel that silently drops half a folder is worse than one that says so.
const PHOTO_TYPES = [".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"];
const UNREADABLE_TYPES = [".heic", ".heif", ".avif", ".tif", ".tiff", ".raw", ".dng"];

function photoReel({
  photos,
  output,
  listPath,
  secondsPerPhoto = 3,
  durations = [],
  caption = "",
  music = "",
  width = 1080,
  height = 1920,
  fps = 30,
}) {
  if (!Array.isArray(photos) || !photos.length)
    throw Error("A reel needs at least one photo.");
  if (!output) throw Error("A reel needs an output file.");
  if (!listPath) throw Error("A reel needs somewhere to write its photo list.");
  const each = seconds(secondsPerPhoto, "the time per photo");
  const lines = [];
  photos.forEach((photo, index) => {
    // One photo can hold longer than the rest, which is what makes a reel feel
    // edited rather than metronomic.
    const hold =
      Array.isArray(durations) && Number.isFinite(Number(durations[index]))
        ? seconds(durations[index], "the time for photo " + (index + 1))
        : each;
    lines.push("file '" + String(photo).replace(/'/g, "'\\''") + "'");
    lines.push("duration " + hold);
  });
  // The concat demuxer needs the last file once more, without a duration, or
  // the final photo is dropped.
  lines.push("file '" + String(photos[photos.length - 1]).replace(/'/g, "'\\''") + "'");
  const fs = require("node:fs");
  fs.writeFileSync(listPath, lines.join("\n") + "\n");

  const filters = [
    "scale=" + width + ":" + height + ":force_original_aspect_ratio=increase",
    "crop=" + width + ":" + height,
    "format=yuv420p",
  ];
  const body = escapeFilterText(caption).trim();
  if (body)
    filters.push(
      "drawtext=text='" +
        body +
        "':fontcolor=white:fontsize=64:box=1:boxcolor=black@0.35:boxborderw=24:x=(w-tw)/2:y=h-th-120",
    );
  const args = [
    "-y",
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    listPath,
  ];
  if (music) args.push("-i", music);
  args.push(
    "-vf",
    filters.join(","),
    "-r",
    String(fps),
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "23",
  );
  if (music) args.push("-c:a", "aac", "-b:a", "128k", "-shortest");
  args.push("-pix_fmt", "yuv420p", output);
  return args;
}

// The photos in a folder, in the order they should appear: by name, which is
// what a camera and a download folder both produce.
function photosIn(folder) {
  const fs = require("node:fs");
  const path = require("node:path");
  return fs
    .readdirSync(folder)
    .filter((name) => PHOTO_TYPES.includes(path.extname(name).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((name) => path.join(folder, name));
}

// Pictures in the folder that cannot be read, so the person is told rather than
// left wondering why the reel came out short.
function unreadableIn(folder) {
  const fs = require("node:fs");
  const path = require("node:path");
  try {
    return fs
      .readdirSync(folder)
      .filter((name) => UNREADABLE_TYPES.includes(path.extname(name).toLowerCase()));
  } catch {
    return [];
  }
}

function defaultOutput(folder, name = "animation") {
  return path.join(folder, name + "-" + Date.now() + ".mp4");
}

module.exports = {
  photoReel,
  photosIn,
  unreadableIn,
  PHOTO_TYPES,
  UNREADABLE_TYPES,
  kenBurns,
  slideshow,
  movingText,
  fade,
  escapeFilterText,
  defaultOutput,
  MAX_SECONDS,
};
