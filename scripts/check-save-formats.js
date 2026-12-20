// Saves a drawing in the real window, as a PNG and as a JPEG, and checks the
// files on disk. The button's dialog is stubbed so the check does not hang.
const { app, dialog } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const studio = require("../app/studio");

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const out = {};
  const downloads = app.getPath("downloads");
  fs.mkdirSync(downloads, { recursive: true });
  studio.open();
  await new Promise((r) => setTimeout(r, 1500));

  // Draw something so the picture is not blank.
  await studio.apply({ act: "mode", mode: "paint" });
  await studio.apply({
    act: "stroke",
    points: [
      { x: 200, y: 300 },
      { x: 500, y: 200 },
      { x: 800, y: 420 },
      { x: 1100, y: 260 },
    ],
    colour: "#2f6fed",
    size: 26,
    opacity: 1,
  });

  const png = await studio.save({ format: "png" });
  const jpeg = await studio.save({ format: "jpeg", quality: 0.8 });
  const custom = await studio.save({
    format: "jpeg",
    path: path.join(os.tmpdir(), "shadow-check", "chosen-name"),
    quality: 0.6,
  });

  // The window's own button: the dialog picks the file, the page saves it.
  const buttonTarget = path.join(downloads, "from-the-button.png");
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: buttonTarget });
  const button = await studio.call("window.STUDIO.save()");

  out.downloads = downloads;
  out.png = { ...png, exists: fs.existsSync(png.path), magic: png.ok ? fs.readFileSync(png.path).subarray(0, 4).toString("hex") : null, size: png.ok ? fs.statSync(png.path).size : 0 };
  out.jpeg = { ...jpeg, exists: fs.existsSync(jpeg.path), magic: jpeg.ok ? fs.readFileSync(jpeg.path).subarray(0, 3).toString("hex") : null, size: jpeg.ok ? fs.statSync(jpeg.path).size : 0 };
  out.custom = { ...custom, exists: fs.existsSync(custom.path || ""), name: custom.path };
  out.button = { result: button, exists: fs.existsSync(buttonTarget) };
  out.listing = fs.readdirSync(downloads);
  const shot = path.join(os.tmpdir(), "save-formats.png");
  fs.writeFileSync(shot, await studio.capture());
  const jpegShot = path.join(os.tmpdir(), "save-formats-jpeg.png");
  await studio.apply({ act: "format", format: "jpeg" });
  await new Promise((r) => setTimeout(r, 300));
  fs.writeFileSync(jpegShot, await studio.capture());
  out.jpegScreenshot = jpegShot;
  out.screenshot = shot;
  console.log(JSON.stringify(out, null, 2));
  app.exit(0);
});
