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
  const frames = Math.round(total * fps);
  return [
    "-y",
    "-loop",
    "1",
    "-i",
    input,
    "-t",
    String(total),
    "-vf",
    "scale=1920:-2,zoompan=z='min(zoom+" +
      ((end - start) / frames).toFixed(6) +
      ",4)':d=" +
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

function defaultOutput(folder, name = "animation") {
  return path.join(folder, name + "-" + Date.now() + ".mp4");
}

module.exports = {
  kenBurns,
  slideshow,
  movingText,
  fade,
  escapeFilterText,
  defaultOutput,
  MAX_SECONDS,
};
