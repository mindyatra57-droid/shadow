const test = require("node:test");
const assert = require("node:assert/strict");

const animate = require("../app/animate");

test("a still photo drifts from one zoom to another", () => {
  const args = animate.kenBurns({ input: "photo.jpg", output: "out.mp4", seconds: 5 });
  const filter = args[args.indexOf("-vf") + 1];
  assert.match(filter, /zoompan=z='min\(/);
  assert.match(filter, /d=150/);
  assert.match(filter, /s=1920x1080/);
  assert.match(filter, /format=yuv420p/);
});

test("the zoom starts where it was told to start, not at 1", () => {
  const filter = (props) => {
    const args = animate.kenBurns({
      input: "photo.jpg",
      output: "out.mp4",
      seconds: 2,
      ...props,
    });
    return args[args.indexOf("-vf") + 1];
  };
  // From 1.5 to 2: the first frame is already at 1.5 and the step carries it
  // to 2 over the clip.
  assert.match(filter({ from: 1.5, to: 2 }), /z='min\(1\.500000\+0\.008333\*on,4\)'/);
  // Asked to hold at 1.5, it holds at 1.5 instead of not moving at all.
  assert.match(
    filter({ from: 1.5, to: 1.5 }),
    /z='min\(1\.500000\+0\.000000\*on,4\)'/,
  );
  // With nothing asked for, it still starts at 1.
  assert.match(filter({}), /z='min\(1\.000000\+/);
});

test("a slideshow cross-fades each picture into the next", () => {
  const args = animate.slideshow({
    inputs: ["a.jpg", "b.jpg", "c.jpg"],
    output: "out.mp4",
    perImage: 2,
    transition: 0.5,
  });
  const filter = args[args.indexOf("-filter_complex") + 1];
  assert.equal((filter.match(/xfade=transition=fade/g) || []).length, 2);
  assert.match(filter, /offset=1\.5/);
  assert.match(filter, /\[v\]$/);
  assert.ok(args.includes("-map"));
});

test("moving text slides in from the side asked for", () => {
  const left = animate.movingText({
    input: "in.mp4",
    output: "out.mp4",
    text: "Dhairy",
    from: "left",
    seconds: 4,
  });
  const filter = left[left.indexOf("-vf") + 1];
  assert.match(filter, /drawtext=text='Dhairy'/);
  assert.match(filter, /x=-tw\+mod/);
  const bottom = animate.movingText({
    input: "in.mp4",
    output: "out.mp4",
    text: "Dhairy",
    from: "bottom",
    seconds: 4,
  });
  // It rises from below the frame, centred across it. The old pattern ended in
  // `y=.*mod`, which a sideways animation with a fixed y matched too, so this
  // passed even when "bottom" behaved like "left".
  const rising = bottom[bottom.indexOf("-vf") + 1];
  assert.match(rising, /x=\(w-tw\)\/2/);
  assert.match(rising, /:y=h-mod\(t\*/);
  assert.doesNotMatch(rising, /x=-tw\+mod/);
});

test("text that contains filter syntax is escaped, not executed", () => {
  const args = animate.movingText({
    input: "in.mp4",
    output: "out.mp4",
    text: "10:30, 100% \\ done",
    seconds: 3,
  });
  const filter = args[args.indexOf("-vf") + 1];
  assert.match(filter, /10\\:30/);
  assert.match(filter, /100\\%/);
  assert.ok(!/,\s*100%/.test(filter.split("'")[1]));
});

test("a fade fades up at the start and down at the end", () => {
  const args = animate.fade({ input: "in.mp4", output: "out.mp4", seconds: 10 });
  const filter = args[args.indexOf("-vf") + 1];
  assert.match(filter, /fade=t=in:st=0:d=0\.5/);
  assert.match(filter, /fade=t=out:st=9\.5:d=0\.5/);
});

test("a length outside ten minutes is refused before ffmpeg starts", () => {
  assert.throws(
    () => animate.kenBurns({ input: "a", output: "b", seconds: 900 }),
    /under ten minutes/,
  );
  assert.throws(() => animate.slideshow({ inputs: ["a"], output: "b" }), /two pictures/);
});

test("a folder of photos becomes one reel, in order, with the last one held", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-reel-"));
  fs.writeFileSync(path.join(dir, "b.jpg"), "x");
  fs.writeFileSync(path.join(dir, "a.png"), "x");
  fs.writeFileSync(path.join(dir, "c.webp"), "x");
  fs.writeFileSync(path.join(dir, "notes.txt"), "x");
  const photos = animate.photosIn(dir);
  assert.deepEqual(
    photos.map((p) => path.basename(p)),
    ["a.png", "b.jpg", "c.webp"],
  );
  const list = path.join(dir, "list.txt");
  const args = animate.photoReel({
    photos,
    output: path.join(dir, "reel.mp4"),
    listPath: list,
    secondsPerPhoto: 2,
  });
  const body = fs.readFileSync(list, "utf8").trim().split("\n");
  assert.equal(body[0], "file '" + photos[0] + "'");
  assert.equal(body[1], "duration 2");
  assert.equal(body.at(-1), "file '" + photos[2] + "'");
  const filter = args[args.indexOf("-vf") + 1];
  assert.match(filter, /crop=1080:1920/);
  assert.ok(!filter.includes("drawtext"));
});

test("a caption and a music bed are added only when they are given", () => {
  const args = animate.photoReel({
    photos: ["/tmp/a.jpg"],
    output: "/tmp/out.mp4",
    listPath: "/tmp/list.txt",
    caption: "Jaipur 6:30 pm",
    music: "/tmp/song.mp3",
  });
  const filter = args[args.indexOf("-vf") + 1];
  assert.match(filter, /drawtext=text='Jaipur 6\\:30 pm'/);
  assert.ok(args.includes("/tmp/song.mp3"));
  assert.ok(args.includes("-shortest"));
});

test("a reel with no photos is refused", () => {
  assert.throws(() => animate.photoReel({ photos: [], output: "a", listPath: "b" }), /at least one photo/);
});

test("one photo can hold longer than the rest", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-reel2-"));
  for (const name of ["a.jpg", "b.png"]) fs.writeFileSync(path.join(dir, name), "x");
  const photos = animate.photosIn(dir);
  const list = path.join(dir, "l.txt");
  animate.photoReel({ photos, output: path.join(dir, "o.mp4"), listPath: list, durations: [2, 6] });
  const body = fs.readFileSync(list, "utf8");
  assert.match(body, /duration 2/);
  assert.match(body, /duration 6/);
});

test("pictures it cannot read are named, not silently dropped", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-reel3-"));
  for (const name of ["a.jpg", "b.heic", "c.avif"]) fs.writeFileSync(path.join(dir, name), "x");
  assert.deepEqual(animate.photosIn(dir).map((p) => path.basename(p)), ["a.jpg"]);
  assert.deepEqual(animate.unreadableIn(dir).sort(), ["b.heic", "c.avif"]);
});
