// Draws in the real drawing app, saves the picture, and photographs the window.
// Run: xvfb-run -a node_modules/.bin/electron scripts/check-studio.js
const { app } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

app.commandLine.appendSwitch("no-sandbox");
app.disableHardwareAcceleration();

const out = process.env.STUDIO_OUT || "/tmp/studio";
fs.mkdirSync(out, { recursive: true });

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

app.whenReady().then(async () => {
  const studio = require("../app/studio");
  try {
    studio.open();
    // The page needs a moment to lay out and paint the paper.
    for (let i = 0; i < 40; i++) {
      try {
        await studio.state();
        break;
      } catch {
        await wait(250);
      }
    }
    const controls = await studio.controls();
    console.log("controls:", controls.length, controls.map((c) => c.act).join(","));

    // A sketch: a quick arc.
    const arc = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      arc.push([200 + t * 400, 300 - Math.sin(t * Math.PI) * 160]);
    }
    console.log("sketch:", JSON.stringify(await studio.apply({ act: "stroke", points: arc, mode: "sketch", size: 6, colour: "#1b1b1f" })));

    // Paint: a thick sweep with a colour.
    const sweep = [];
    for (let i = 0; i <= 20; i++) sweep.push([220 + i * 18, 480 + Math.sin(i / 3) * 30]);
    console.log("paint:", JSON.stringify(await studio.apply({ act: "stroke", points: sweep, mode: "paint", size: 26, colour: "#2b6cb0" })));

    // Watercolour: soft overlapping washes.
    for (const [x, y] of [[900, 320], [980, 380], [1040, 300]]) {
      const wash = [];
      for (let i = 0; i <= 12; i++) wash.push([x + i * 6, y + Math.sin(i / 2) * 8]);
      console.log("wash:", JSON.stringify(await studio.apply({ act: "stroke", points: wash, mode: "watercolour", size: 60, colour: "#d6336c", opacity: 0.8 })));
    }

    // A fill inside a closed shape: draw a box, then fill it.
    const box = [[600, 620], [860, 620], [860, 780], [600, 780], [600, 620]];
    console.log("box:", JSON.stringify(await studio.apply({ act: "stroke", points: box, mode: "paint", size: 4, colour: "#1b1b1f" })));
    console.log("fill:", JSON.stringify(await studio.apply({ act: "fill", x: 730, y: 700, colour: "#f2a900" })));
    // The eraser takes a bite out of the painted sweep.
    console.log("erase:", JSON.stringify(await studio.apply({ act: "erase", on: true })));
    console.log(
      "rub:",
      JSON.stringify(
        await studio.apply({
          act: "stroke",
          points: [[300, 470], [380, 480], [460, 470]],
          size: 22,
        }),
      ),
    );
    await studio.apply({ act: "erase", on: false });
    console.log("state:", JSON.stringify(await studio.state()));

    const shot = await studio.capture();
    fs.writeFileSync(path.join(out, "studio.png"), shot);
    const saved = await studio.save();
    console.log("saved:", JSON.stringify(saved));
    if (saved.ok) fs.copyFileSync(saved.path, path.join(out, "drawing.png"));
    console.log("shot bytes:", shot.length);
  } catch (error) {
    console.error("FAILED:", error && error.stack ? error.stack : error);
    process.exitCode = 1;
  } finally {
    setTimeout(() => app.quit(), 400);
  }
});
