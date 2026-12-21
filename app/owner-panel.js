// The owner panel: one window, only reachable in owner mode.
//
// It shows the copies of this build that have run, what broke, and every try at
// the owner gate with whether the password was right. Nothing else is kept:
// no messages, no files, no window titles, no screenshots. The panel says so on
// the page itself.
const { BrowserWindow } = require("electron");
const log = require("./owner-log");
const brand = require("./brand-data");

let panel = null;

const escape = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (one) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[one],
  );

const when = (iso) => {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return String(iso ?? "");
  return new Date(at).toISOString().replace("T", " ").slice(0, 19) + " UTC";
};

function page(dir, { version = "" } = {}) {
  const data = log.read(dir);
  const device = data.devices[0] || {};
  const cell = (value) => "<td>" + escape(value) + "</td>";
  const table = (head, body, empty) =>
    body.length
      ? "<table><thead><tr>" +
        head.map((one) => "<th>" + escape(one) + "</th>").join("") +
        "</tr></thead><tbody>" +
        body.map((row) => "<tr>" + row.map(cell).join("") + "</tr>").join("") +
        "</tbody></table>"
      : '<p class="empty">' + escape(empty) + "</p>";
  const gate = data.attempts.map((one) => [when(one.at), one.ok ? "right" : "wrong"]);
  const errors = data.errors.map((one) => [when(one.at), one.kind, one.text]);
  return `<!doctype html><html><head><meta charset="utf-8">
<title>${escape(brand.name)} · owner panel</title>
<style>
:root{color-scheme:dark}
body{margin:0;padding:28px 32px;background:#0d0f12;color:#e8eaed;
font:14px/1.5 system-ui,Segoe UI,Roboto,sans-serif}
h1{font-size:20px;margin:0 0 4px}
h2{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#9aa0a6;
margin:28px 0 8px}
.sub{color:#9aa0a6;margin:0 0 18px}
.card{background:#15181d;border:1px solid #23272e;border-radius:12px;padding:14px 16px}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;padding:7px 8px;border-bottom:1px solid #23272e;
font-variant-numeric:tabular-nums;vertical-align:top}
th{color:#9aa0a6;font-weight:600;font-size:11px;text-transform:uppercase;
letter-spacing:.05em}
tr:last-child td{border-bottom:0}
.empty{color:#9aa0a6;margin:0}
.privacy{margin-top:26px;padding:14px 16px;border-radius:12px;background:#12171c;
border:1px solid #23272e;color:#c8ccd1}
code{background:#1d2229;padding:1px 5px;border-radius:5px}
</style></head><body>
<h1>Owner panel</h1>
<p class="sub">${escape(brand.name)} ${escape(version)} · this PC · device
<code>${escape(String(device.id || "").slice(0, 8))}</code></p>

<h2>This device</h2>
<div class="card">${table(
    ["Device", "Version", "First seen", "Last seen", "Runs"],
    device.id
      ? [[device.id, device.version || version, when(device.firstSeen), when(device.lastSeen), String(device.runs || 1)]]
      : [],
    "No record yet.",
  )}</div>

<h2>Owner gate attempts</h2>
<div class="card">${table(["When", "Password"], gate, "Nobody has tried the gate on this PC yet.")}</div>

<h2>Errors and crashes</h2>
<div class="card">${table(["When", "Kind", "What happened"], errors, "Nothing has broken on this PC.")}</div>

<div class="privacy"><strong>What is kept, and what is not.</strong>
Device id, app version, first and last seen, crash and error text, and each try
at the owner gate with whether the password was right. Nothing else: no
messages, no chats, no files, no window titles, no screenshots, and never the
password itself. The records stay on this PC in <code>owner-log.json</code>.</div>
</body></html>`;
}

function open(dir, { version = "" } = {}) {
  const html = page(dir, { version });
  const url = "data:text/html;charset=utf-8," + encodeURIComponent(html);
  if (panel && !panel.isDestroyed()) {
    panel.loadURL(url);
    panel.show();
    panel.focus();
    return true;
  }
  panel = new BrowserWindow({
    width: 900,
    height: 720,
    title: brand.name + " · owner panel",
    backgroundColor: "#0d0f12",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  panel.on("closed", () => (panel = null));
  panel.loadURL(url);
  return true;
}

module.exports = { open, page };
