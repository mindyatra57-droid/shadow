// Video, with ffmpeg: cut, join, caption, add or replace sound, make a reel.
//
// Every function here builds an argument list and nothing else, so the exact
// command can be tested without ffmpeg installed. The one place that runs it is
// `run`, which refuses with a plain sentence when ffmpeg is missing instead of
// failing halfway through a file.
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const MAX_SECONDS = 3600;

function seconds(value, name) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > MAX_SECONDS)
    throw Error("Give " + name + " in seconds, under an hour.");
  return n;
}

function stamp(value) {
  const n = seconds(value, "the time");
  const hours = Math.floor(n / 3600);
  const minutes = Math.floor((n % 3600) / 60);
  const rest = (n % 60).toFixed(3).padStart(6, "0");
  return (
    String(hours).padStart(2, "0") +
    ":" +
    String(minutes).padStart(2, "0") +
    ":" +
    rest
  );
}

// One piece out of a longer file. A stream copy is instant but lands on the
// nearest keyframe, which can be a second or two off; `precise` re-encodes so
// the cut is exactly where it was asked for.
function cut({ input, start = 0, duration, output, precise = false }) {
  if (!input || !output) throw Error("A cut needs an input and an output.");
  const args = ["-y", "-ss", stamp(start), "-i", input];
  if (duration != null) args.push("-t", stamp(duration));
  if (precise)
    args.push(
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "18",
      "-c:a",
      "aac",
      "-b:a",
      "160k",
    );
  else args.push("-c", "copy");
  args.push(output);
  return args;
}

// Several files end to end. The list is written to a text file because that is
// the only way ffmpeg's concat demuxer accepts an arbitrary number of pieces.
function joinList(inputs, listPath) {
  const body = inputs
    .map((file) => "file '" + String(file).replace(/'/g, "'\\''") + "'")
    .join("\n");
  fs.writeFileSync(listPath, body + "\n");
  return listPath;
}

function join({ inputs, output, listPath }) {
  if (!Array.isArray(inputs) || inputs.length < 2)
    throw Error("A join needs at least two files.");
  if (!output) throw Error("A join needs an output file.");
  return [
    "-y",
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    joinList(inputs, listPath),
    "-c",
    "copy",
    output,
  ];
}

// Captions from plain lines: one subtitle file, burned into the picture so the
// result plays anywhere without a second file.
function srt(lines, { secondsPerLine = 3 } = {}) {
  const at = (n) => {
    const total = Math.max(0, n);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const rest = Math.floor(total % 60);
    const ms = Math.round((total - Math.floor(total)) * 1000);
    return (
      String(hours).padStart(2, "0") +
      ":" +
      String(minutes).padStart(2, "0") +
      ":" +
      String(rest).padStart(2, "0") +
      "," +
      String(ms).padStart(3, "0")
    );
  };
  return lines
    .map((line, i) => {
      const from = i * secondsPerLine;
      return (
        i +
        1 +
        "\n" +
        at(from) +
        " --> " +
        at(from + secondsPerLine) +
        "\n" +
        String(line).replace(/\s+/g, " ").trim() +
        "\n"
      );
    })
    .join("\n");
}

// Long lines are broken at word boundaries, because a subtitle that runs off
// the frame is the same as no subtitle.
function wrap(line, width = 42) {
  const words = String(line).split(/\s+/).filter(Boolean);
  const out = [];
  let row = "";
  for (const word of words) {
    if (!row) row = word;
    else if ((row + " " + word).length <= width) row += " " + word;
    else {
      out.push(row);
      row = word;
    }
  }
  if (row) out.push(row);
  return out.join("\n");
}

function caption({
  input,
  lines,
  output,
  srtPath,
  secondsPerLine = 3,
  fontSize = 0,
  position = "",
}) {
  if (!input || !output) throw Error("A caption needs an input and an output.");
  if (!Array.isArray(lines) || !lines.length)
    throw Error("A caption needs at least one line.");
  fs.writeFileSync(srtPath, srt(lines.map((line) => wrap(line)), { secondsPerLine }));
  // The path is used inside a filter, so the colons and backslashes Windows
  // paths have must be escaped or ffmpeg reads them as filter syntax.
  const escaped = srtPath
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'");
  // Bottom is the default; centre or top is one word away.
  const alignment = position === "top" ? 8 : position === "middle" ? 5 : 2;
  const style = ["Alignment=" + alignment];
  if (fontSize) style.push("FontSize=" + Math.round(Number(fontSize)));
  return [
    "-y",
    "-i",
    input,
    "-vf",
    "subtitles='" + escaped + "':force_style='" + style.join(",") + "'",
    "-c:a",
    "copy",
    output,
  ];
}

// Sound over a picture: replace it, or mix the new sound under the old one.
function audio({ input, sound, output, mode = "replace", volume = 1 }) {
  if (!input || !sound || !output)
    throw Error("Adding sound needs a video, a sound file and an output.");
  const level = Number.isFinite(Number(volume)) ? Number(volume) : 1;
  if (mode === "mix")
    return [
      "-y",
      "-i",
      input,
      "-i",
      sound,
      "-filter_complex",
      "[1:a]volume=" + level + "[s];[0:a][s]amix=inputs=2:duration=first[a]",
      "-map",
      "0:v",
      "-map",
      "[a]",
      "-c:v",
      "copy",
      "-shortest",
      output,
    ];
  return [
    "-y",
    "-i",
    input,
    "-i",
    sound,
    "-map",
    "0:v",
    "-map",
    "1:a",
    "-c:v",
    "copy",
    "-shortest",
    output,
  ];
}

// A reel: the middle of the frame, cut to 9:16, the way a phone shows it.
function reel({ input, output, start = 0, duration, width = 1080, height = 1920 }) {
  if (!input || !output) throw Error("A reel needs an input and an output.");
  const args = ["-y"];
  if (start) args.push("-ss", stamp(start));
  args.push("-i", input);
  if (duration != null) args.push("-t", stamp(duration));
  args.push(
    "-vf",
    "scale=" +
      width +
      ":" +
      height +
      ":force_original_aspect_ratio=increase,crop=" +
      width +
      ":" +
      height,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "23",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    output,
  );
  return args;
}

function available(command = "ffmpeg") {
  const { spawnSync } = require("node:child_process");
  try {
    const probe = spawnSync(command, ["-version"], { timeout: 5000 });
    return probe.status === 0;
  } catch {
    return false;
  }
}

// Runs ffmpeg and can be stopped. A stop kills the process, which is the only
// honest way to cancel a render: the output file is incomplete and is deleted.
function run(args, { command = "ffmpeg", timeout = 10 * 60 * 1000, signal } = {}) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve({ ok: false, reason: "cancelled", line: "Stopped." });
    const child = execFile(
      command,
      args,
      { timeout, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (stopped) return;
        if (error)
          return resolve({
            ok: false,
            line:
              "ffmpeg could not do that: " +
              String(stderr || error.message)
                .split("\n")
                .filter(Boolean)
                .slice(-1)
                .join(" ")
                .slice(0, 200),
          });
        resolve({ ok: true, line: "Done.", output: stdout });
      },
    );
    let stopped = false;
    const abort = () => {
      stopped = true;
      try {
        child.kill("SIGTERM");
      } catch {}
      // The partial file is not a video; do not leave it lying around.
      const output = args[args.length - 1];
      if (typeof output === "string" && !output.startsWith("-")) {
        try {
          fs.unlinkSync(output);
        } catch {}
      }
      resolve({ ok: false, reason: "cancelled", line: "Stopped, and the half-made file was removed." });
    };
    signal?.addEventListener("abort", abort, { once: true });
  });
}

module.exports = {
  cut,
  wrap,
  join,
  joinList,
  caption,
  srt,
  audio,
  reel,
  available,
  run,
  stamp,
  MAX_SECONDS,
};
