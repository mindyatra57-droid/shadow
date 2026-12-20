// Shadow Music: the player inside Shadow. A person can browse, search, make
// playlists and play; Shadow does the same through named controls, so "put all
// the songs showing into my player" is one action and not a click hunt.
const core = window.MusicCore;
const audio = document.getElementById("audio");

const state = {
  files: [],
  library: [],
  playlists: [],
  view: { kind: "all", name: "" },
  queue: [],
  index: -1,
  playing: false,
  shuffle: false,
  repeat: "all",
  volume: 0.8,
};

function save() {
  const data = {
    playlists: state.playlists,
    shuffle: state.shuffle,
    repeat: state.repeat,
    volume: state.volume,
    view: state.view,
  };
  if (window.musicSave) window.musicSave(data).catch(() => {});
}

function note(text) {
  const line = document.getElementById("note");
  if (line) line.textContent = text;
}

function byId(id) {
  return state.library.find((item) => item.id === id) || null;
}

function visibleTracks() {
  if (state.view.kind === "playlist") {
    const list = state.playlists.find((item) => item.name === state.view.name);
    const byTrack = new Map(state.library.map((item) => [item.id, item]));
    return core.allShowing(list, byTrack);
  }
  return state.library;
}

function render() {
  const list = document.getElementById("list");
  const query = document.getElementById("search").value;
  const tracks = core.search(visibleTracks(), query);
  list.replaceChildren();
  if (!tracks.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = state.library.length
      ? "Nothing matches that."
      : "No songs yet. Add a music folder.";
    list.append(empty);
  }
  for (const track of tracks) {
    const row = document.createElement("div");
    row.className = "row" + (state.queue[state.index]?.id === track.id ? " playing" : "");
    row.dataset.act = "track:" + track.id;
    row.dataset.id = track.id;

    const play = document.createElement("button");
    play.type = "button";
    play.className = "play";
    // Plain words, not a glyph the font may not have.
    play.textContent = state.queue[state.index]?.id === track.id && state.playing ? "Pause" : "Play";
    play.dataset.act = "play:" + track.id;
    play.title = "Play " + track.title;

    const words = document.createElement("div");
    const title = document.createElement("div");
    title.className = "title";
    title.textContent = track.title;
    const artist = document.createElement("div");
    artist.className = "artist";
    artist.textContent = track.artist || "Unknown artist";
    words.append(title, artist);

    const time = document.createElement("span");
    time.className = "time";
    time.textContent = track.seconds ? core.formatTime(track.seconds) : "";

    const more = document.createElement("button");
    more.type = "button";
    more.textContent = "Add";
    more.dataset.act = "addTo:" + track.id;
    more.title = "Add to the playlist he names";

    row.append(play, words, time, more);
    list.append(row);
  }
  const playlists = document.getElementById("playlists");
  playlists.replaceChildren();
  for (const playlist of state.playlists) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.act = "playlist:" + playlist.name;
    button.textContent = playlist.name + " (" + playlist.tracks.length + ")";
    button.setAttribute(
      "aria-pressed",
      String(state.view.kind === "playlist" && state.view.name === playlist.name),
    );
    button.onclick = () => {
      state.view = { kind: "playlist", name: playlist.name };
      render();
    };
    playlists.append(button);
  }
  document.getElementById("all").setAttribute("aria-pressed", String(state.view.kind === "all"));
  const playing = state.queue[state.index];
  document.getElementById("nowTitle").textContent = playing ? playing.title : "Nothing playing";
  document.getElementById("nowArtist").textContent = playing ? playing.artist || "" : "";
  document.getElementById("toggle").textContent = state.playing ? "Pause" : "Play";
  document.getElementById("shuffle").setAttribute("aria-pressed", String(state.shuffle));
  document.getElementById("repeat").setAttribute("aria-pressed", String(state.repeat !== "off"));
  document.getElementById("repeat").textContent =
    state.repeat === "one" ? "Repeat one" : "Repeat";
}

function load(track) {
  if (!track) return;
  audio.src = "file://" + encodeURI(track.file.replace(/\\/g, "/"));
  audio.volume = state.volume;
}

async function play(index) {
  if (!state.queue.length) return { ok: false, reason: "Nothing in the queue." };
  const at = index === undefined ? state.index : index;
  const target = at >= 0 ? at : 0;
  state.index = target;
  const track = state.queue[target];
  load(track);
  try {
    await audio.play();
    state.playing = true;
  } catch (error) {
    state.playing = false;
    note("This file would not play: " + (error && error.message ? error.message : "unknown"));
  }
  render();
  return { ok: true, playing: state.queue[state.index] };
}

function pause() {
  audio.pause();
  state.playing = false;
  render();
  return { ok: true };
}

// "Whatever playlist is showing" goes into the player, in its own order.
function setQueue(tracks, { shuffle = state.shuffle, seed = Date.now() } = {}) {
  state.queue = core.order(tracks, { shuffle, seed });
  state.index = state.queue.length ? 0 : -1;
  return state.queue.length;
}

function playlist(name, create = true) {
  const wanted = String(name || "").trim();
  if (!wanted) return null;
  let found = state.playlists.find((item) => item.name.toLowerCase() === wanted.toLowerCase());
  if (!found && create) {
    found = core.makePlaylist(wanted);
    state.playlists.push(found);
  }
  return found || null;
}

window.MUSIC = {
  state: () => ({
    songs: state.library.length,
    queue: state.queue.length,
    index: state.index,
    playing: state.playing,
    shuffle: state.shuffle,
    repeat: state.repeat,
    view: state.view,
    now: state.queue[state.index] || null,
    playlists: state.playlists.map((item) => ({ name: item.name, songs: item.tracks.length })),
  }),

  controls() {
    const list = [];
    for (const element of document.querySelectorAll("[data-act]")) {
      const rect = element.getBoundingClientRect();
      if (!rect.width && !rect.height) continue;
      list.push({
        act: element.dataset.act,
        label: (element.textContent || element.value || element.title || "").trim().slice(0, 60),
        x: Math.round(rect.x + rect.width / 2),
        y: Math.round(rect.y + rect.height / 2),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      });
    }
    return list;
  },

  // Everything Shadow can do, by name.
  async apply(command = {}) {
    const act = String(command.act || "");
    try {
      if (act === "setLibrary") {
        state.files = Array.isArray(command.files) ? command.files : state.files;
        state.library = core.library(state.files);
        render();
        return { ok: true, songs: state.library.length };
      }
      if (act === "search") {
        document.getElementById("search").value = String(command.text || "");
        render();
        return { ok: true, showing: core.search(visibleTracks(), command.text).length };
      }
      if (act === "play") {
        const wanted = String(command.text || "").trim();
        if (wanted) {
          const found = core.search(visibleTracks(), wanted);
          if (!found.length) return { ok: false, reason: "No song matches \"" + wanted + "\"." };
          setQueue(found, { seed: wanted });
        } else if (!state.queue.length) {
          setQueue(visibleTracks());
        }
        return await play(command.index === undefined ? undefined : Number(command.index));
      }
      if (act === "playPlaylist" || act === "queuePlaylist") {
        const list = playlist(command.text, false);
        if (!list) return { ok: false, reason: "There is no playlist called that." };
        const byTrack = new Map(state.library.map((item) => [item.id, item]));
        const tracks = core.allShowing(list, byTrack);
        if (!tracks.length) return { ok: false, reason: "That playlist is empty." };
        setQueue(tracks);
        return act === "queuePlaylist" ? { ok: true, queued: tracks.length } : await play(0);
      }
      if (act === "pause") return pause();
      if (act === "toggle") return state.playing ? pause() : play();
      if (act === "next" || act === "prev") {
        if (!state.queue.length) return { ok: false, reason: "Nothing is playing." };
        const move = core.step(state.queue, state.index, act === "next" ? 1 : -1, {
          repeat: state.repeat,
        });
        if (move.stopped) {
          pause();
          return { ok: true, stopped: true };
        }
        return play(move.index);
      }
      if (act === "seek") {
        const fraction = Math.max(0, Math.min(1, Number(command.fraction)));
        if (Number.isFinite(fraction) && audio.duration)
          audio.currentTime = fraction * audio.duration;
        return { ok: true };
      }
      if (act === "volume") {
        state.volume = Math.max(0, Math.min(1, Number(command.volume)));
        audio.volume = state.volume;
        save();
        return { ok: true, volume: state.volume };
      }
      if (act === "shuffle") {
        state.shuffle = command.on === undefined ? !state.shuffle : Boolean(command.on);
        save();
        render();
        return { ok: true, shuffle: state.shuffle };
      }
      if (act === "repeat") {
        const next = { off: "all", all: "one", one: "off" };
        state.repeat = command.mode && next[command.mode] ? command.mode : next[state.repeat];
        save();
        render();
        return { ok: true, repeat: state.repeat };
      }
      if (act === "newPlaylist" || act === "makePlaylist") {
        const name = String(command.name || command.text || "").trim();
        if (!name) return { ok: false, reason: "A playlist needs a name." };
        const list = playlist(name);
        if (command.fromShowing) {
          const ids = core.search(visibleTracks(), document.getElementById("search").value)
            .map((item) => item.id);
          core.addToPlaylist(list, ids);
        }
        save();
        render();
        return { ok: true, playlist: list.name, songs: list.tracks.length };
      }
      // A playlist he handed over: a folder of songs, saved under a name and
      // put on screen, so "play kar" plays exactly those.
      if (act === "setPlaylist") {
        const name = String(command.name || "Playlist").trim().slice(0, 80) || "Playlist";
        const incoming = (Array.isArray(command.files) ? command.files : []).map(String);
        if (!incoming.length) return { ok: false, reason: "I found no songs in there." };
        // The path keeps the case it has on disk: a song's title is read from
        // it, and "Kesariya" is not "kesariya". Only the identity is lowercased.
        const before = new Set((state.files || []).map((file) => String(file).toLowerCase()));
        const added = incoming.filter((file) => !before.has(file.toLowerCase()));
        state.files = [...(state.files || []), ...added];
        state.library = core.library(state.files);
        const known = new Set(state.library.map((item) => item.id));
        const ids = incoming.filter((file) => known.has(file));
        const list = playlist(name, true);
        core.addToPlaylist(list, ids);
        state.view = { kind: "playlist", name: list.name };
        save();
        render();
        return {
          ok: true,
          playlist: list.name,
          songs: list.tracks.length,
          added: ids.length,
          library: state.library.length,
        };
      }
      if (act === "addShowing" || act === "addAll") {
        const name = String(command.name || command.text || "").trim();
        if (!name) return { ok: false, reason: "Which playlist should they go into?" };
        const list = playlist(name);
        const ids = core.search(visibleTracks(), document.getElementById("search").value).map(
          (item) => item.id,
        );
        const added = core.addToPlaylist(list, ids);
        save();
        render();
        return { ok: true, playlist: list.name, added: added.length, songs: list.tracks.length };
      }
      if (act === "addTo") {
        const id = String(command.id || "");
        const list = playlist(command.name, true);
        const added = core.addToPlaylist(list, [id]);
        save();
        render();
        return { ok: true, added: added.length };
      }
      if (act === "removeFrom") {
        const list = playlist(command.name, false);
        if (!list) return { ok: false, reason: "There is no playlist called that." };
        const gone = core.removeFromPlaylist(list, command.id);
        save();
        render();
        return { ok: true, removed: gone };
      }
      if (act === "view") {
        if (command.text && command.text !== "all") {
          const list = playlist(command.text, false);
          if (!list) return { ok: false, reason: "There is no playlist called that." };
          state.view = { kind: "playlist", name: list.name };
        } else state.view = { kind: "all", name: "" };
        render();
        return { ok: true, view: state.view };
      }
      throw Error("This player cannot do that: " + act);
    } catch (error) {
      return { ok: false, reason: error.message };
    }
  },

  pickFolder() {
    if (!window.musicPickFolder) return Promise.resolve({ ok: false });
    return window.musicPickFolder().then((answer) => {
      if (answer && answer.files) {
        state.files = answer.files;
        state.library = core.library(state.files);
        render();
        note(answer.files.length + " songs found in " + (answer.folder || "the folder"));
      }
      return answer;
    });
  },
};

// The page's own buttons.
document.getElementById("pick").onclick = () => window.MUSIC.pickFolder();
document.getElementById("all").onclick = () => {
  state.view = { kind: "all", name: "" };
  render();
};
// A name is asked for in the window itself: this app has no browser prompt to
// fall back on, and a question he cannot answer is a button that does nothing.
function askName(question, run) {
  const bar = document.getElementById("ask");
  const input = document.getElementById("askInput");
  const go = document.getElementById("askGo");
  const cancel = document.getElementById("askCancel");
  document.getElementById("askWhat").textContent = question;
  bar.hidden = false;
  input.value = "";
  input.focus();
  const close = () => {
    bar.hidden = true;
    go.onclick = null;
    cancel.onclick = null;
    input.onkeydown = null;
  };
  go.onclick = () => {
    const name = input.value.trim();
    close();
    if (name) run(name);
  };
  cancel.onclick = close;
  input.onkeydown = (event) => {
    if (event.key === "Enter") go.click();
    if (event.key === "Escape") close();
  };
}
document.getElementById("newPlaylist").onclick = () =>
  askName("New playlist", (name) => window.MUSIC.apply({ act: "makePlaylist", name, fromShowing: false }));
document.getElementById("queueAll").onclick = () =>
  askName("Save this view as a playlist called", (name) =>
    window.MUSIC.apply({ act: "makePlaylist", name, fromShowing: true }),
  );
document.getElementById("addShowing").onclick = () =>
  askName("Add these songs to the playlist called", (name) =>
    window.MUSIC.apply({ act: "addShowing", name }),
  );
document.getElementById("search").oninput = () => render();
document.getElementById("toggle").onclick = () => window.MUSIC.apply({ act: "toggle" });
document.getElementById("next").onclick = () => window.MUSIC.apply({ act: "next" });
document.getElementById("prev").onclick = () => window.MUSIC.apply({ act: "prev" });
document.getElementById("shuffle").onclick = () => window.MUSIC.apply({ act: "shuffle" });
document.getElementById("repeat").onclick = () => window.MUSIC.apply({ act: "repeat" });
document.getElementById("seek").oninput = (event) =>
  window.MUSIC.apply({ act: "seek", fraction: Number(event.target.value) / 1000 });
document.getElementById("volume").oninput = (event) =>
  window.MUSIC.apply({ act: "volume", volume: Number(event.target.value) / 100 });

audio.addEventListener("timeupdate", () => {
  const elapsed = document.getElementById("elapsed");
  const total = document.getElementById("total");
  const seek = document.getElementById("seek");
  if (elapsed) elapsed.textContent = core.formatTime(audio.currentTime);
  if (total) total.textContent = core.formatTime(audio.duration || 0);
  if (seek && audio.duration) seek.value = String(Math.round((audio.currentTime / audio.duration) * 1000));
});
audio.addEventListener("ended", () => {
  window.MUSIC.apply({ act: "next" });
});
audio.addEventListener("error", () => {
  state.playing = false;
  note("That file would not play.");
  render();
});

// What the app already knew, from the last time it ran.
async function boot() {
  if (window.musicLoad) {
    try {
      const saved = await window.musicLoad();
      if (saved) {
        state.files = saved.files || [];
        state.library = core.library(state.files);
        state.playlists = (saved.playlists || []).map((item) => core.makePlaylist(item.name, item.tracks));
        state.shuffle = Boolean(saved.shuffle);
        state.repeat = saved.repeat || "all";
        state.volume = typeof saved.volume === "number" ? saved.volume : 0.8;
        state.view = saved.view || { kind: "all", name: "" };
        audio.volume = state.volume;
        const volume = document.getElementById("volume");
        if (volume) volume.value = String(Math.round(state.volume * 100));
      }
    } catch {}
  }
  render();
  note(state.library.length ? state.library.length + " songs" : "No songs yet. Add a music folder.");
}
boot();
