// Opens every window of the packaged build, from the packaged asar itself.
//
// The window checks in this folder drive the code from the checkout, which
// proves the source works but not that the thing people install does. This
// runs Electron with the asar the installer ships as its app path, so the files
// it opens are the ones in `dist/linux-unpacked/resources/app.asar`, byte for
// byte, and it screenshots each window as it goes.
//
//   node scripts/start.js scripts/packaged-windows.js          # module windows and the drawing app
//   PHASE=2 node scripts/start.js scripts/packaged-windows.js  # setup, helper, coach
//
// Pictures and a JSON report land in /tmp/packaged.
//
// The tray menu is not here. It is a native tray pop-up, and a headless X
// server has no tray host to attach it to: constructing one blocks forever.
// The menu page is loaded and screenshotted from the checkout by
// `scripts/audit-windows.js` instead.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { app, BrowserWindow, webContents } = require("electron");

const ASAR =
  process.env.SHADOW_ASAR ||
  path.join(__dirname, "..", "dist", "linux-unpacked", "resources", "app.asar");
const OUT = "/tmp/packaged";
const PHASE = String(process.env.PHASE || "1");

fs.mkdirSync(OUT, { recursive: true });
app.commandLine.appendSwitch("no-sandbox");
app.disableHardwareAcceleration();
// A run of its own, so a real config on this machine is never touched.
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "shadow-packaged-")));
// Closing the last window must not end the run: Electron quits by default.
app.on("window-all-closed", () => {});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// A hidden window can answer capturePage() with nothing at all. A capture that
// does not land in five seconds is recorded as such instead of stalling.
const soon = (promise, ms, label) =>
  Promise.race([
    Promise.resolve(promise),
    new Promise((_, fail) => setTimeout(() => fail(Error("timed out: " + label)), ms)),
  ]);
const at = (name) => path.join(ASAR, "app", name);
const seen = [];
const failures = [];

async function shot(label) {
  const pages = webContents
    .getAllWebContents()
    .filter((w) => w.getType() === "window" && !w.isDestroyed());
  const record = {
    label,
    windows: pages.map((w) => ({
      url: path.basename(w.getURL() || ""),
      title: w.getTitle(),
      // Setup hides itself while the helper or the coach is on screen, and a
      // hidden window answers a capture with nothing. It is still counted.
      visible: BrowserWindow.fromWebContents(w)?.isVisible() !== false,
    })),
  };
  seen.push(record);
  for (const w of pages) {
    if (BrowserWindow.fromWebContents(w)?.isVisible() === false) continue;
    try {
      const png = (await soon(w.capturePage(), 5000, "capture " + w.getURL())).toPNG();
      if (png.length)
        fs.writeFileSync(
          path.join(OUT, label + "-" + path.basename(w.getURL() || "window").replace(/\W+/g, "_") + ".png"),
          png,
        );
    } catch (error) {
      failures.push(label + " capture: " + (error && error.message));
    }
  }
  return record;
}

async function step(name, run) {
  try {
    await run();
  } catch (error) {
    failures.push(name + ": " + (error && (error.message || String(error))));
  }
}

app
  .whenReady()
  .then(async () => {
    const result = { asar: ASAR, version: app.getVersion(), packaged: app.isPackaged };
    let n = 1;

    if (PHASE === "1") {
      // The real main process, from the archive the installer carries.
      await step("boot", async () => {
        require(at("main.js"));
        await wait(6000);
      });
      await step("bar", async () => {
        await shot(String(n++).padStart(2, "0") + "-boot");
      });
      const mods = [
        ["notes", "notes-window", (m) => m.open()],
        ["cards", "cards-window", (m) => m.open()],
        ["reader", "reader-window", (m) => m.open()],
        ["music", "music-window", (m) => m.open()],
        ["terminal", "terminal-window", (m) => m.open(os.tmpdir())],
        ["explorer", "explorer-window", (m) => m.open(os.tmpdir())],
        ["editor", "editor-window", (m) => m.open()],
      ];
      for (const [name, file, run] of mods) {
        await step(name, async () => {
          const mod = require(at(file + ".js"));
          await run(mod);
          await wait(1500);
          const record = await shot(String(n++).padStart(2, "0") + "-" + name);
          result[name] = {
            windows: record.windows,
            state: await Promise.resolve(mod.state && mod.state()).catch(() => null),
          };
          if (mod.close) await mod.close();
          await wait(500);
        });
      }
      // Draw in the drawing app and save the drawing, then read the file's own
      // date back: the name it saves under carries the person's clock.
      await step("studio", async () => {
        const studio = require(at("studio.js"));
        studio.open();
        await wait(2500);
        const before = await studio.state().catch((e) => ({ error: e.message }));
        const mode = await studio.apply({ act: "mode", mode: "paint" });
        await studio.apply({
          act: "stroke",
          points: [
            { x: 40, y: 40 },
            { x: 220, y: 180 },
            { x: 400, y: 60 },
          ],
          colour: "#ff0000",
          size: 14,
        });
        await studio.apply({
          act: "stroke",
          points: [
            { x: 60, y: 240 },
            { x: 380, y: 260 },
          ],
          colour: "#0055ff",
          size: 10,
        });
        const target = path.join(OUT, "drawing.png");
        const saved = await studio.save({ path: target });
        // Then once with no path: the name the app chooses is the person's own
        // clock, so it can be read back and compared with the machine's.
        const auto = await studio.save({});
        const info = fs.statSync(target);
        const record = await shot(String(n++).padStart(2, "0") + "-studio");
        result.studio = {
          mode,
          state: before,
          saved,
          auto,
          file: {
            bytes: info.size,
            mtime: info.mtime.toISOString(),
            local: new Date(info.mtime).toLocaleString("en-IN", {
              timeZone: "Asia/Calcutta",
              hour12: false,
            }),
          },
          windows: record.windows,
        };
        await studio.close();
      });
    }

    if (PHASE === "2") {
      // The first-run flow and the two windows it puts on the desktop.
      await step("setup", async () => {
        const { Setup } = require(at("setup-window.js"));
        const instance = new Setup({
          permissions: () => ({ mic: "allow", input: "allow", screen: "allow" }),
          transcribe: async () => "",
          isScroll: () => false,
          stopListening: () => {},
          showBar: () => {},
          remember: () => {},
        });
        instance.open("welcome");
        await wait(2500);
        result.setup = { windows: (await shot(String(n++).padStart(2, "0") + "-setup")).windows };
        await step("helper", async () => {
          await instance.showHelper("ctl");
          await wait(1800);
          result.helper = { windows: (await shot(String(n++).padStart(2, "0") + "-helper")).windows };
          instance.endHelper(false);
        });
        await step("coach", async () => {
          instance.startCoach();
          await wait(1800);
          result.coach = { windows: (await shot(String(n++).padStart(2, "0") + "-coach")).windows };
        });
        await wait(300);
        try {
          instance.window?.destroy();
          instance.coach?.destroy();
        } catch {}
      });
    }

    result.failures = failures;
    result.seen = seen.map((s) => s.label + ": " + s.windows.map((w) => w.url).join("+"));
    fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(result, null, 1));
    console.log("packaged windows: " + (failures.length ? failures.join(" | ") : "every window opened"));
    app.exit(failures.length ? 1 : 0);
  })
  .catch((error) => {
    fs.writeFileSync(
      path.join(OUT, "report.json"),
      JSON.stringify({ fatal: String((error && error.stack) || error) }, null, 1),
    );
    console.log("packaged windows: " + (error && error.message));
    app.exit(1);
  });
