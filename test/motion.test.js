const test = require("node:test");
const assert = require("node:assert/strict");
const {
  humanPath,
  duration,
  settleBeforeClick,
  strokePoints,
} = require("../app/motion");

// A repeatable random source.
function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}
const bounds = { x: 0, y: 0, width: 1280, height: 800 };

test("the pointer always ends exactly on the target in whole pixels", () => {
  for (let seed = 1; seed < 40; seed++) {
    const start = { x: 20 + seed * 7, y: 700 - seed * 9 };
    const end = { x: 1200 - seed * 11, y: 60 + seed * 5 };
    const route = humanPath(start, end, { bounds, random: seeded(seed) });
    assert.deepEqual({ x: route.at(-1).x, y: route.at(-1).y }, end);
    for (const [i, p] of route.entries()) {
      assert.ok(Number.isInteger(p.x) && Number.isInteger(p.y));
      assert.ok(p.x >= 0 && p.x < 1280 && p.y >= 0 && p.y < 800);
      if (i) assert.ok(p.t >= route[i - 1].t);
    }
  }
});

test("long moves arc, take longer and settle after a small overshoot", () => {
  const start = { x: 100, y: 400 },
    end = { x: 1100, y: 400 };
  const route = humanPath(start, end, { bounds, random: seeded(7) });
  // Curved: some point leaves the straight horizontal line.
  assert.ok(route.some((p) => Math.abs(p.y - 400) >= 3));
  // Overshoot: some point passes the target, then comes back.
  assert.ok(route.some((p) => p.x > 1100));
  // Slow start: the first 20% of the time covers well under 20% of the way.
  const total = route.at(-1).t;
  const early = route.filter((p) => p.t <= total * 0.2).at(-1);
  assert.ok(early.x - 100 < 1000 * 0.2);
  assert.ok(duration(1000, false) > duration(100, false));
  assert.ok(duration(1000, true) > duration(1000, false));
  assert.ok(total >= 300 && total <= 900);
});

test("tiny moves jump straight there, and clicks wait a human moment", () => {
  assert.deepEqual(humanPath({ x: 5, y: 5 }, { x: 6, y: 5 }), [
    { x: 6, y: 5, t: 0 },
  ]);
  const short = humanPath({ x: 10, y: 10 }, { x: 60, y: 10 }, { bounds });
  assert.ok(short.every((p) => p.x <= 60));
  for (let i = 0; i < 20; i++) {
    const ms = settleBeforeClick();
    assert.ok(ms >= 45 && ms <= 100);
  }
});

test("an overshoot near the edge stays on the screen", () => {
  const route = humanPath(
    { x: 100, y: 400 },
    { x: 1279, y: 400 },
    { bounds, random: seeded(3) },
  );
  assert.ok(route.every((p) => p.x <= 1279));
  assert.equal(route.at(-1).x, 1279);
});

test("a stroke on the 0-1000 grid lands in the units the pointer moves in", () => {
  // 1920x1080 at 150% scaling: the screen reports 1280x720, the pointer moves
  // in 1920x1080. Without the conversion the stroke is drawn at two thirds of
  // its intended position, which is what "drawing is off" looks like.
  const bounds = { x: 0, y: 0, width: 1280, height: 720 };
  const scale = (p) => ({ x: Math.round(p.x * 1.5), y: Math.round(p.y * 1.5) });
  const grid = [
    [500, 500],
    [0, 0],
    [1000, 1000],
    [250, 750],
  ];
  const plain = strokePoints(grid, bounds);
  assert.deepEqual(plain, [
    { x: 640, y: 360 },
    { x: 0, y: 0 },
    { x: 1280, y: 720 },
    { x: 320, y: 540 },
  ]);
  const scaled = strokePoints(grid, bounds, scale);
  assert.deepEqual(scaled, [
    { x: 960, y: 540 },
    { x: 0, y: 0 },
    { x: 1920, y: 1080 },
    { x: 480, y: 810 },
  ]);
});

test("a stroke starts from the screen's own origin", () => {
  const bounds = { x: -1920, y: 0, width: 1920, height: 1080 };
  assert.deepEqual(strokePoints([[0, 0], [1000, 1000]], bounds), [
    { x: -1920, y: 0 },
    { x: 0, y: 1080 },
  ]);
});

test("a point outside the area is held inside it, with the margin asked for", () => {
  const area = { x: 100, y: 50, width: 800, height: 600 };
  assert.deepEqual(
    strokePoints(
      [
        [0, 0],
        [1000, 1000],
      ],
      area,
      undefined,
      2,
    ),
    [
      { x: 102, y: 52 },
      { x: 898, y: 648 },
    ],
  );
});
