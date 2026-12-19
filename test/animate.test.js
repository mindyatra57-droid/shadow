const test = require("node:test");
const assert = require("node:assert/strict");

const animate = require("../app/animate");

test("a still photo drifts from one zoom to another", () => {
  const args = animate.kenBurns({ input: "photo.jpg", output: "out.mp4", seconds: 5 });
  const filter = args[args.indexOf("-vf") + 1];
  assert.match(filter, /zoompan=z='min\(zoom\+/);
  assert.match(filter, /d=150/);
  assert.match(filter, /s=1920x1080/);
  assert.match(filter, /format=yuv420p/);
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
  assert.match(bottom[bottom.indexOf("-vf") + 1], /y=-th\+mod|y=.*mod/);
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
