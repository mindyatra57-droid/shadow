// A folder on this PC, served so he can look at it in a browser.
//
// Only on this machine's own loopback address: this is for showing him what was
// just built, not for publishing it. Nothing outside the folder is reachable,
// and the address dies when the server is closed.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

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

function createServer(folder) {
  return http.createServer((request, response) => {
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
    response.writeHead(200, {
      "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Content-Length": body.length,
      "Cache-Control": "no-store",
    });
    if (request.method === "HEAD") response.end();
    else response.end(body);
  });
}

// port 0 asks the system for a free one, which avoids clashing with anything
// he already runs.
function serve(folder, { port = 0, host = "127.0.0.1" } = {}) {
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory())
    throw Error("There is no folder at " + folder);
  const server = createServer(folder);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const address = server.address();
      const url = "http://" + host + ":" + address.port + "/";
      resolve({
        url,
        port: address.port,
        folder,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
            server.closeAllConnections?.();
          }),
      });
    });
  });
}

// A folder as one zip, so it can be handed over or dragged into a host. No
// account, no key, nothing published: the person does that step.
function exportZip(folder, target) {
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory())
    throw Error("There is no folder at " + folder);
  if (!target) throw Error("Where should the zip go?");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (process.platform === "win32")
    return {
      tool: "powershell.exe",
      args: [
        "-NoProfile",
        "-Command",
        "Compress-Archive -Path '" +
          path.join(folder, "*") +
          "' -DestinationPath '" +
          target +
          "' -Force",
      ],
    };
  return { tool: "zip", args: ["-r", "-q", target, "."], cwd: folder };
}

module.exports = { serve, createServer, resolve, exportZip, TYPES };
