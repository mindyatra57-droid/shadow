// Facts about this computer that the assistant can answer without a model.
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);

const gb = (bytes) => {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return "?";
  return (n / 1024 ** 3).toFixed(1) + " GB";
};

// Every fixed disk, with what is left. Read-only, no prompts, nothing changed.
async function drives({ platform = process.platform, exec = run } = {}) {
  try {
    if (platform === "win32") {
      const { stdout } = await exec(
        "powershell",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Select-Object DeviceID,Size,FreeSpace | ConvertTo-Json -Compress",
        ],
        { windowsHide: true, timeout: 10000 },
      );
      const parsed = JSON.parse(stdout || "[]");
      const rows = (Array.isArray(parsed) ? parsed : [parsed]).filter(
        (d) => d && d.DeviceID,
      );
      if (!rows.length) return "No fixed drives found.";
      return rows
        .map(
          (d) =>
            d.DeviceID +
            "  " +
            gb(d.FreeSpace) +
            " free of " +
            gb(d.Size),
        )
        .join("\n");
    }
    const { stdout } = await exec("df", ["-k"], { timeout: 10000 });
    const lines = String(stdout).trim().split("\n").slice(1);
    const rows = [];
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 6) continue;
      // df -k: filesystem, size, used, available, capacity, mount point.
      const [, size, , avail, , ...mount] = parts;
      // Skip the in-memory filesystems that are not a disk he can free up.
      const where = mount.join(" ");
      if (!where.startsWith("/")) continue;
      if (/^\/(dev|sys|proc|run|snap|System|private\/var\/vm)/.test(where))
        continue;
      rows.push(
        where +
          "  " +
          gb(Number(avail) * 1024) +
          " free of " +
          gb(Number(size) * 1024),
      );
    }
    return rows.length ? rows.join("\n") : "No drives found.";
  } catch {
    return "Could not read the drives.";
  }
}

module.exports = { drives, gb };

// Installing an app on Windows through winget. The package is resolved first:
// an exact id installs, anything ambiguous comes back as a list to choose from
// and nothing is installed.
const winget = (args, exec, timeout) =>
  exec("winget", args, {
    windowsHide: true,
    timeout,
    maxBuffer: 4 * 1024 * 1024,
  });

async function installApp(name, { platform = process.platform, exec = run } = {}) {
  const wanted = String(name || "").trim();
  if (!wanted) return { ok: false, text: "Which app should I install?" };
  if (platform !== "win32")
    return {
      ok: false,
      text: "Installing apps is available on Windows.",
    };
  try {
    const { stdout } = await winget(
      [
        "search",
        "--exact",
        "--id",
        wanted,
        "--accept-source-agreements",
        "--disable-interactivity",
      ],
      exec,
      60000,
    );
    if (!/\bInstaller\b|No package found/i.test(stdout) || /No package found/i.test(stdout)) {
      const broad = await winget(
        ["search", wanted, "--accept-source-agreements", "--disable-interactivity"],
        exec,
        60000,
      );
      const names = String(broad.stdout)
        .split("\n")
        .slice(1)
        .map((line) => line.trim())
        .filter((line) => line && !/^-+$/.test(line))
        .slice(0, 6);
      if (!names.length)
        return { ok: false, text: "No package found for " + wanted + "." };
      return {
        ok: false,
        text:
          "I found these for " + wanted + ". Which one?\n" + names.join("\n"),
      };
    }
    const { stdout: done } = await winget(
      [
        "install",
        "--id",
        wanted,
        "--exact",
        "--silent",
        "--accept-package-agreements",
        "--accept-source-agreements",
        "--disable-interactivity",
      ],
      exec,
      600000,
    );
    return {
      ok: true,
      text: /successfully installed/i.test(done)
        ? wanted + " is installed."
        : wanted + " finished. Check the window for details.",
    };
  } catch (error) {
    return {
      ok: false,
      text: "Could not install " + wanted + ". " + (error?.message || ""),
    };
  }
}

module.exports = { drives, gb, installApp };
