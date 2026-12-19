"use strict";
// WhatsApp Web needs a real Chrome-family browser. Shadow ships as an Electron
// app and cannot hand its own Chromium to puppeteer, so we use the browser that
// is already on the PC: Chrome first, then Edge, which every Windows 10/11
// machine has. A path can be forced with SHADOW_CHROME_PATH.
const fs = require("node:fs");
const path = require("node:path");

function candidates(platform, env) {
  const programFiles = env.PROGRAMFILES || "C:\\Program Files";
  const programFilesX86 = env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)";
  const localAppData = env.LOCALAPPDATA || "";
  if (platform === "win32") {
    const list = [
      [path.join(programFiles, "Google", "Chrome", "Application", "chrome.exe"), "Chrome"],
      [path.join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"), "Chrome"],
      [path.join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe"), "Edge"],
      [path.join(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe"), "Edge"],
    ];
    if (localAppData) {
      list.push([path.join(localAppData, "Google", "Chrome", "Application", "chrome.exe"), "Chrome"]);
      list.push([path.join(localAppData, "Microsoft", "Edge", "Application", "msedge.exe"), "Edge"]);
    }
    return list;
  }
  if (platform === "darwin") {
    return [
      ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "Chrome"],
      ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "Edge"],
      ["/Applications/Chromium.app/Contents/MacOS/Chromium", "Chromium"],
    ];
  }
  return [
    ["/usr/bin/google-chrome", "Chrome"],
    ["/usr/bin/google-chrome-stable", "Chrome"],
    ["/usr/bin/microsoft-edge", "Edge"],
    ["/usr/bin/chromium", "Chromium"],
    ["/usr/bin/chromium-browser", "Chromium"],
  ];
}

function findBrowser(platform = process.platform, env = process.env, exists = fs.existsSync) {
  if (env.SHADOW_CHROME_PATH) {
    if (exists(env.SHADOW_CHROME_PATH)) {
      return { path: env.SHADOW_CHROME_PATH, name: "Chrome (SHADOW_CHROME_PATH)" };
    }
    return null;
  }
  for (const [file, name] of candidates(platform, env)) {
    if (file && exists(file)) return { path: path.normalize(file), name };
  }
  return null;
}

module.exports = { candidates, findBrowser };
