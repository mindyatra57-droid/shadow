// The owner panel: one window, only reachable in owner mode.
//
// It reads the records the app already keeps - devices, gate attempts, errors,
// health, tokens (names only), learned abilities and backups - and refreshes
// itself while it is open, so a crash or a failed gate attempt shows up without
// anyone reopening it. Nothing else is kept: no messages, no files, no window
// titles, no screenshots. The page says so itself.
const { BrowserWindow } = require("electron");
const path = require("node:path");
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

function page() {
  return `<!doctype html><html><head><meta charset="utf-8">
<title>${escape(brand.name)} · owner panel</title>
<style>
:root{color-scheme:dark}
body{margin:0;padding:26px 32px;background:#0d0f12;color:#e8eaed;
font:14px/1.5 system-ui,Segoe UI,Roboto,sans-serif}
h1{font-size:20px;margin:0 0 4px}
h2{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#9aa0a6;
margin:26px 0 8px}
.sub{color:#9aa0a6;margin:0 0 16px}
.card{background:#15181d;border:1px solid #23272e;border-radius:12px;padding:14px 16px}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;padding:7px 8px;border-bottom:1px solid #23272e;
font-variant-numeric:tabular-nums;vertical-align:top}
th{color:#9aa0a6;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.05em}
tr:last-child td{border-bottom:0}
.empty{color:#9aa0a6;margin:0}
.alert{margin:0 0 16px;padding:12px 16px;border-radius:12px;background:#2a1416;
border:1px solid #5c2226;color:#ffd7d7}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.k{background:#15181d;border:1px solid #23272e;border-radius:10px;padding:10px 12px}
.k b{display:block;font-size:19px;font-weight:600}
.k span{color:#9aa0a6;font-size:11px;text-transform:uppercase;letter-spacing:.05em}
.privacy{margin-top:24px;padding:14px 16px;border-radius:12px;background:#12171c;
border:1px solid #23272e;color:#c8ccd1}
code{background:#1d2229;padding:1px 5px;border-radius:5px}
</style></head><body>
<h1>Owner panel</h1>
<p class="sub" id="sub">loading…</p>
<div id="alerts"></div>
<h2>Health</h2><div class="grid" id="health"></div>
<h2>This device</h2><div class="card" id="device"></div>
<h2>Owner gate attempts</h2><div class="card" id="gate"></div>
<h2>Errors and crashes</h2><div class="card" id="errors"></div>
<h2>Sign-in tokens (names only, never values)</h2><div class="card" id="tokens"></div>
<h2>Learned abilities</h2><div class="card" id="abilities"></div>
<h2>Encrypted backups</h2><div class="card" id="backups"></div>
<div class="privacy"><strong>What is kept, and what is not.</strong>
Device id, app version, first and last seen, crash and error text, each try at the
owner gate with whether the password was right, health numbers, the names of stored
sign-in tokens, the names of learned abilities and the names of backups. Nothing
else: no messages, no chats, no files, no window titles, no screenshots, no token
values, and never the password. Records stay on this PC in <code>owner-log.json</code>.</div>
<script>
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const when = (iso) => { const at = Date.parse(iso);
  return Number.isFinite(at) ? new Date(at).toISOString().replace("T"," ").slice(0,19) + " UTC" : esc(iso); };
const table = (head, rows, empty) => rows.length
  ? "<table><thead><tr>" + head.map((h) => "<th>" + esc(h) + "</th>").join("") +
    "</tr></thead><tbody>" + rows.map((r) => "<tr>" + r.map((c) => "<td>" + esc(c) + "</td>").join("") + "</tr>").join("") +
    "</tbody></table>"
  : '<p class="empty">' + esc(empty) + "</p>";
let seenErrors = null, seenAttempts = null, alerts = [];
function render(data) {
  const h = data.health || {};
  const d = data.devices[0] || {};
  document.getElementById("sub").textContent =
    "${escape(brand.name)} " + (data.version || "") + " · this PC · device " + (d.id || "").slice(0, 8);
  document.getElementById("health").innerHTML = [
    ["errors 24h", h.errors24h ?? 0], ["gate wrong", h.gateWrong ?? 0],
    ["memory MB", h.memoryUsedMb ?? 0], ["disk free MB", h.diskFreeMb ?? 0],
  ].map(([k, v]) => '<div class="k"><b>' + esc(v) + "</b><span>" + esc(k) + "</span></div>").join("");
  document.getElementById("device").innerHTML = table(
    ["Device", "Version", "First seen", "Last seen", "Runs"],
    d.id ? [[d.id, d.version || data.version || "", when(d.firstSeen), when(d.lastSeen), String(d.runs || 1)]] : [],
    "No record yet.");
  document.getElementById("gate").innerHTML = table(
    ["When", "Password"],
    (data.attempts || []).map((one) => [when(one.at), one.ok ? "right" : "wrong"]),
    "Nobody has tried the gate on this PC yet.");
  const older = (data.errors || []).filter((one) => one.older).length;
  document.getElementById("errors").innerHTML =
    (older
      ? '<p class="empty" style="margin-bottom:10px">' + esc(older) +
        " of these happened on an earlier build. They are kept as history and are not a fault in the version you are running.</p>"
      : "") +
    table(
      ["When", "Build", "Kind", "What happened"],
      (data.errors || []).map((one) => [
        when(one.at),
        (one.version || "unknown") + (one.older ? " (earlier build)" : ""),
        one.kind,
        one.text,
      ]),
      "Nothing has broken on this PC.");
  document.getElementById("tokens").innerHTML = table(
    ["Service"], (data.tokens || []).map((one) => [one]),
    data.tokensAvailable === false ? "This machine has no key store, so no token can be kept." : "No sign-in token stored.");
  document.getElementById("abilities").innerHTML = table(
    ["Ability"], (data.abilities || []).map((one) => [one]),
    "No ability taught yet.");
  document.getElementById("backups").innerHTML = table(
    ["When", "File", "Bytes"],
    (data.backups || []).map((one) => [when(one.at), one.name, String(one.bytes || 0)]),
    "No backup taken yet.");
  // Anything that arrived since this page opened is called out at the top.
  const errors = (data.errors || []).map((one) => one.at + "|" + one.text);
  const attempts = (data.attempts || []).map((one) => one.at + "|" + one.ok);
  if (seenErrors !== null && errors.length > seenErrors.length)
    alerts.unshift("New error at " + when((data.errors[0] || {}).at));
  if (seenAttempts !== null && attempts.length > seenAttempts.length)
    alerts.unshift("New owner gate attempt at " + when((data.attempts[0] || {}).at) +
      " (" + ((data.attempts[0] || {}).ok ? "right" : "wrong") + ")");
  seenErrors = errors;
  seenAttempts = attempts;
  document.getElementById("alerts").innerHTML = alerts.length
    ? '<div class="alert">' + alerts.slice(0, 4).map(esc).join("<br>") + "</div>" : "";
}
async function refresh() {
  try { render(await window.shadowOwner.read()); } catch (error) {
    document.getElementById("sub").textContent = "could not read the records";
  }
}
refresh();
setInterval(refresh, 4000);
</script>
</body></html>`;
}

function open({ read }) {
  const html = page();
  const url = "data:text/html;charset=utf-8," + encodeURIComponent(html);
  if (!panel || panel.isDestroyed()) {
    panel = new BrowserWindow({
      width: 940,
      height: 780,
      title: brand.name + " · owner panel",
      backgroundColor: "#0d0f12",
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "owner-panel-preload.js"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });
    panel.on("closed", () => (panel = null));
  }
  panel.__read = read;
  panel.loadURL(url);
  panel.show();
  panel.focus();
  return true;
}

// Every open panel reads through this, and main answers with what it just read.
function reading() {
  return panel && !panel.isDestroyed() && typeof panel.__read === "function"
    ? panel.__read
    : null;
}

module.exports = { open, page, reading, window: () => panel };
