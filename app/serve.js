// A folder on this PC, served so he can look at it in a browser.
//
// It answers on this PC and on the same WiFi, so a page built here can be
// opened on his phone without sending it anywhere: nothing outside the folder
// is reachable, only reading is allowed, and the address dies when the server
// is closed or the app quits. An edited file shows up on its own: the page
// listens for a reload instead of waiting for him to refresh.
const http = require("node:http");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".txt": "text/plain; charset=utf-8",
};

// The path the page listens on for "the folder changed".
const LIVE_PATH = "/__shadow/live";
const LIVE_SCRIPT =
  '<script>(function(){try{var s=new EventSource("' +
  LIVE_PATH +
  '");s.onmessage=function(){location.reload()};}catch(e){}})();</script>';

// A request path never reaches outside the folder, whatever it contains.
function resolve(folder, url) {
  let pathname = "/";
  try {
    pathname = decodeURIComponent(new URL(url, "http://localhost").pathname);
  } catch {
    return null;
  }
  const root = path.resolve(folder);
  const target = path.resolve(root, "." + pathname);
  if (target !== root && !target.startsWith(root + path.sep)) return null;
  return target;
}

// The addresses this PC answers on for other devices on the same network.
function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family !== "IPv4" || net.internal) continue;
      if (!out.includes(net.address)) out.push(net.address);
    }
  }
  return out;
}

// Everything under the folder, as one string: names, sizes and change times.
// Used when the platform cannot watch a folder tree, and by the tests.
function snapshot(folder) {
  const parts = [];
  const walk = (dir, prefix) => {
    let names = [];
    try {
      names = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    names.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of names) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, prefix + entry.name + "/");
      else {
        try {
          const stat = fs.statSync(full);
          parts.push(prefix + entry.name + ":" + stat.size + ":" + stat.mtimeMs);
        } catch {
          // A file that vanished mid-walk is not a change worth reporting.
        }
      }
    }
  };
  walk(folder, "");
  return parts.join("|");
}

// A folder is watched where the platform can watch a tree, and looked at once a
// second where it cannot (Linux), so an edited file reaches the page either way.
function watchTree(folder, onChange) {
  let watcher = null;
  let poll = null;
  let closed = false;
  let timer = null;
  const fire = () => {
    if (closed) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!closed) onChange();
    }, 80);
  };
  try {
    watcher = fs.watch(folder, { recursive: true }, fire);
    watcher.on("error", () => {});
  } catch {
    watcher = null;
  }
  if (!watcher) {
    let last = snapshot(folder);
    poll = setInterval(() => {
      const next = snapshot(folder);
      if (next === last) return;
      last = next;
      fire();
    }, 800);
    poll.unref?.();
  }
  return {
    close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      try {
        watcher?.close();
      } catch {
        // Already gone.
      }
      if (poll) clearInterval(poll);
    },
  };
}

// Every server that is running, so the app can close them all when it quits
// instead of leaving a port open behind a window that is gone.
const open = new Set();

function createServer(folder, { live = true } = {}) {
  const clients = new Set();
  const watching = live
    ? watchTree(folder, () => {
        for (const response of clients) {
          try {
            response.write("data: reload\n\n");
          } catch {
            clients.delete(response);
          }
        }
      })
    : null;
  const server = http.createServer((request, response) => {
    let pathname = "";
    try {
      pathname = new URL(request.url || "/", "http://localhost").pathname;
    } catch {
      pathname = "";
    }
    if (live && pathname === LIVE_PATH) {
      response.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
      });
      response.write(": connected\n\n");
      clients.add(response);
      const drop = () => clients.delete(response);
      request.on("close", drop);
      response.on("close", drop);
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" });
      response.end("Only GET");
      return;
    }
    let file = resolve(folder, request.url || "/");
    if (!file) {
      response.writeHead(403);
      response.end("Outside the folder");
      return;
    }
    try {
      if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    } catch {
      // Fall through to the 404 below.
    }
    let body;
    try {
      body = fs.readFileSync(file);
    } catch {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found: " + (request.url || "/"));
      return;
    }
    const type = TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
    // A page carries the reload listener, so an edit shows up by itself.
    if (live && type.startsWith("text/html")) body = withLiveScript(body);
    response.writeHead(200, {
      "Content-Type": type,
      "Content-Length": body.length,
      "Cache-Control": "no-store",
    });
    if (request.method === "HEAD") response.end();
    else response.end(body);
  });
  server.on("close", () => {
    watching?.close();
    for (const response of clients) {
      try {
        response.end();
      } catch {
        // Already closed.
      }
    }
    clients.clear();
    open.delete(server);
  });
  return server;
}

function withLiveScript(body) {
  const text = body.toString("utf8");
  // Found by walking the page itself, not its lowercased copy: a letter like
  // the Turkish İ lowercases to two characters, which moves every position
  // after it and put the listener inside the closing tag.
  const close = /<\/body>/gi;
  let at = -1;
  for (let found; (found = close.exec(text)); ) at = found.index;
  const out =
    at >= 0
      ? text.slice(0, at) + LIVE_SCRIPT + text.slice(at)
      : text + LIVE_SCRIPT;
  return Buffer.from(out, "utf8");
}

// port 0 asks the system for a free one, which avoids clashing with anything
// he already runs. It answers on this PC and on the same WiFi: the loopback
// address is for him, the others are for his phone.
function serve(folder, { port = 0, host = "0.0.0.0", live = true } = {}) {
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory())
    throw Error("There is no folder at " + folder);
  const server = createServer(folder, { live });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const address = server.address();
      const lan = lanAddresses().map((ip) => "http://" + ip + ":" + address.port + "/");
      const url = "http://127.0.0.1:" + address.port + "/";
      // A server left running must not keep the app alive on its own.
      server.unref?.();
      open.add(server);
      resolve({
        url,
        port: address.port,
        folder,
        phone: lan[0] || "",
        lanUrls: lan,
        urls: [url, ...lan],
        close: () =>
          new Promise((done) => {
            open.delete(server);
            server.close(() => done());
            server.closeAllConnections?.();
          }),
      });
    });
  });
}

// Every running page, closed at once. Called when the app quits, so quitting
// the app does not leave a server answering on the network.
function closeAll() {
  const servers = [...open];
  return Promise.all(
    servers.map(
      (server) =>
        new Promise((done) => {
          open.delete(server);
          try {
            server.close(() => done());
            server.closeAllConnections?.();
          } catch {
            done();
          }
        }),
    ),
  ).then(() => servers.length);
}

// ---- one folder as a zip, without asking another program to do it ----------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0 ^ -1;
  for (let i = 0; i < buffer.length; i++)
    c = (c >>> 8) ^ CRC_TABLE[(c ^ buffer[i]) & 0xff];
  return (c ^ -1) >>> 0;
}

function dosTime(date) {
  // Zip counts the year from 1980 in nine bits, so it holds 1980 to 2107. A
  // file dated outside that range (a copy with no clock behind it, or one from
  // a PC whose clock was wrong) used to be written as a negative or oversized
  // number, which throws, and one such file stopped the whole zip with a raw
  // range error. The year is held to what zip can carry instead.
  const year = Number.isFinite(date?.getFullYear?.())
    ? Math.min(2107, Math.max(1980, date.getFullYear()))
    : 1980;
  const time =
    (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day =
    ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

// The bytes of a zip holding exactly these files, written here so a locked
// folder is a file left out and a sentence, not a raw error from a shell.
function buildZip(files) {
  // A zip without zip64 keeps every count in two bytes and every size in four.
  // Past those, the write itself throws a range error that says nothing a
  // person can act on, so the limit is named before anything is written.
  if (files.length > 0xffff)
    throw Error(
      "This folder holds " +
        files.length.toLocaleString("en-US") +
        " files, and a zip made here can hold 65,535. Zip a smaller folder.",
    );
  const total = files.reduce((sum, file) => sum + (file.data?.length || 0), 0);
  if (total > 0xffffffff)
    throw Error(
      "This folder holds " +
        Math.round(total / 1e9) +
        " GB, and a zip made here can hold 4 GB. Zip a smaller folder.",
    );
  const locals = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const data = file.data;
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(data);
    const { time, day } = dosTime(file.at || new Date());
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(day, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const header = Buffer.concat([local, name]);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt16LE(time, 12);
    entry.writeUInt16LE(day, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([entry, name]));
    locals.push(header, body);
    offset += header.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

// Every file under the folder, one entry each. A file that cannot be read
// (open in another program, no permission) is left out and named, never a
// reason to fail the whole zip.
async function collectFiles(folder) {
  const files = [];
  const skipped = [];
  const walk = async (dir, prefix) => {
    let entries = [];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (prefix) skipped.push({ name: prefix.replace(/\/$/, ""), why: error.code || "unreadable" });
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const name = prefix + entry.name;
      if (entry.isDirectory()) {
        await walk(full, name + "/");
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        const [data, stat] = await Promise.all([fsp.readFile(full), fsp.stat(full)]);
        files.push({ name, data, at: stat.mtime });
      } catch (error) {
        skipped.push({ name, why: error.code || "in use" });
      }
    }
  };
  await walk(folder, "");
  return { files, skipped };
}

async function zipFolder(folder, target) {
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory())
    throw Error("There is no folder at " + folder);
  if (!target) throw Error("Where should the zip go?");
  const { files, skipped } = await collectFiles(folder);
  if (!files.length)
    throw Error(
      "Nothing in " + folder + " could be read, so there is no zip to make." +
        (skipped.length ? " " + skipped.length + " file(s) were in use." : ""),
    );
  const zip = buildZip(files);
  try {
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, zip);
  } catch (error) {
    throw Error(
      "I could not write the zip at " +
        target +
        " (" +
        (error.code || "write failed") +
        "). Close anything using that folder and try again.",
    );
  }
  return { path: target, files: files.length, skipped, bytes: zip.length };
}

module.exports = {
  serve,
  createServer,
  resolve,
  closeAll,
  zipFolder,
  buildZip,
  watchTree,
  snapshot,
  lanAddresses,
  withLiveScript,
  LIVE_PATH,
  LIVE_SCRIPT,
  TYPES,
};
