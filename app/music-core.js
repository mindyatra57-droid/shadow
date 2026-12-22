// The music player's head, with no page in it: what a file is called, what a
// playlist holds, what plays next, and what "put everything that is showing
// into my player" actually means. The page only plays what this decides.

const AUDIO = new Set([
  ".mp3", ".m4a", ".aac", ".wav", ".flac", ".ogg", ".oga", ".opus", ".wma", ".aiff", ".alac",
]);

function isAudio(file) {
  const name = String(file || "").toLowerCase();
  const dot = name.lastIndexOf(".");
  return dot > 0 && AUDIO.has(name.slice(dot));
}

// "Artist - Title.mp3", "01 - Title.mp3", "Title.mp3": the name carries what
// the tags would say, and it is all this needs to sort and search.
function parseName(file) {
  const base = String(file || "").split(/[\\/]/).pop() || "";
  const withoutExtension = base.replace(/\.[^.]+$/, "").trim();
  const cleaned = withoutExtension.replace(/^\s*\d{1,3}\s*[-.)]\s*/, "").trim();
  const dash = cleaned.split(/\s+[-–—]\s+/);
  if (dash.length >= 2) {
    const artist = dash[0].trim();
    const title = dash.slice(1).join(" - ").trim();
    if (artist && title) return { artist, title };
  }
  return { artist: "", title: cleaned || base };
}

function track(file, extra = {}) {
  const { artist, title } = parseName(file);
  return {
    id: String(file),
    file: String(file),
    title,
    artist: extra.artist || artist,
    album: extra.album || "",
    seconds: Number(extra.seconds) || 0,
  };
}

// Everything found in the folders he added, sorted the way a person looks for a
// song: by title, with the ones that have no artist last.
function trackNumber(file) {
  const base = String(file || "").split(/[\\/]/).pop() || "";
  const lead = /^\s*(\d{1,3})\s*[-._ )]/.exec(base);
  return lead ? Number(lead[1]) : Number.POSITIVE_INFINITY;
}

function library(files = []) {
  const seen = new Set();
  const tracks = [];
  for (const file of files) {
    if (!isAudio(file)) continue;
    const key = String(file).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tracks.push(track(file));
  }
  // An album keeps the order it was recorded in: a number in the file name wins
  // over the title, so "02 - Two" does not come after "03 - Three".
  tracks.sort((a, b) => {
    const first = trackNumber(a.file);
    const second = trackNumber(b.file);
    if (first !== second) return first - second;
    return (
      (a.title || "").localeCompare(b.title || "", undefined, { sensitivity: "base" }) ||
      (a.artist || "").localeCompare(b.artist || "", undefined, { sensitivity: "base" })
    );
  });
  return tracks;
}

function search(tracks, query) {
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) return tracks;
  const words = needle.split(/\s+/).filter(Boolean);
  return tracks.filter((item) => {
    const hay = (item.title + " " + item.artist + " " + item.album).toLowerCase();
    return words.every((word) => hay.includes(word));
  });
}

// A playlist is a name and a list of track ids. Nothing is copied: the file is
// played where it lies.
function makePlaylist(name, tracks = []) {
  return {
    name: String(name || "Playlist").trim().slice(0, 80) || "Playlist",
    tracks: [...new Set(tracks.map(String))],
  };
}

function addToPlaylist(playlist, ids = []) {
  const have = new Set(playlist.tracks);
  const added = [];
  for (const id of ids.map(String)) {
    if (have.has(id)) continue;
    have.add(id);
    playlist.tracks.push(id);
    added.push(id);
  }
  return added;
}

function removeFromPlaylist(playlist, id) {
  const before = playlist.tracks.length;
  playlist.tracks = playlist.tracks.filter((trackId) => trackId !== String(id));
  return playlist.tracks.length !== before;
}

// "Whatever playlist is showing" is the queue: everything in it, in order, into
// the player he names.
function allShowing(playlist, tracksById) {
  const out = [];
  for (const id of playlist?.tracks || []) {
    const found = tracksById.get(String(id));
    if (found) out.push(found);
  }
  return out;
}

// What plays next. Shuffle keeps a stable order per seed, so "shuffle" twice
// does not lose where it was.
function order(tracks, { shuffle = false, seed = 1 } = {}) {
  const list = [...tracks];
  if (!shuffle) return list;
  let random = hash(seed);
  for (let i = list.length - 1; i > 0; i--) {
    random = (random * 1103515245 + 12345) % 2147483648;
    const j = Math.floor((random / 2147483648) * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function hash(seed) {
  const text = String(seed);
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 16777619);
  }
  return Math.abs(value) % 2147483647;
}

// Next and previous, with the three ways a player repeats.
function step(queue, index, direction = 1, { repeat = "all" } = {}) {
  const size = queue.length;
  if (!size) return { index: -1, stopped: true };
  const next = index + (direction >= 0 ? 1 : -1);
  if (next >= size) {
    if (repeat === "off") return { index: size - 1, stopped: true };
    return { index: repeat === "one" ? Math.max(0, index) : 0, stopped: false };
  }
  if (next < 0) return { index: repeat === "all" ? size - 1 : 0, stopped: false };
  return { index: next, stopped: false };
}

function formatTime(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return minutes + ":" + String(rest).padStart(2, "0");
}

// The same object in the page and in a test.
if (typeof window !== "undefined") window.MusicCore = {
  AUDIO,
  isAudio,
  parseName,
  track,
  library,
  search,
  makePlaylist,
  addToPlaylist,
  removeFromPlaylist,
  allShowing,
  order,
  step,
  formatTime,
  fileUrl,
};

// A file path as the URL the audio element opens. Every part is encoded, so a
// name holding #, ? or % still points at the file and not at a fragment of it.
function fileUrl(file) {
  const parts = String(file || "").replace(/\\/g, "/").split("/");
  return (
    "file://" +
    parts
      .map((part, index) =>
        index === 0 && /^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part),
      )
      .join("/")
  );
}

module.exports = {
  AUDIO,
  isAudio,
  parseName,
  track,
  library,
  search,
  makePlaylist,
  addToPlaylist,
  removeFromPlaylist,
  allShowing,
  order,
  step,
  formatTime,
  fileUrl,
};
