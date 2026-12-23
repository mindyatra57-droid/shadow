// The drawing itself, with no page in it: where a stroke goes, how thick it is,
// what a fill covers, and how a watercolour edge bleeds. The window is only a
// surface that draws what this returns, so the same stroke is drawn the same
// way every time, and a test can look at the numbers without a screen.

const MODES = ["sketch", "paint", "watercolour"];

// The page and a test both get these: the drawing's name carries the person's
// own clock and the app's name as brand.json spells it, not a copy typed here.
const localtime =
  typeof require === "function" ? require("./localtime") : window.LocalTime;
const brand = typeof require === "function" ? require("./brand-data") : window.BRAND;

function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

function smooth(points, steps = 4) {
  const list = (points || []).filter(
    (point) => point && Number.isFinite(point.x) && Number.isFinite(point.y),
  );
  if (list.length < 3) return list.map((point) => ({ x: point.x, y: point.y }));
  const out = [];
  for (let i = 0; i < list.length - 1; i++) {
    const p0 = list[i - 1] || list[i];
    const p1 = list[i];
    const p2 = list[i + 1];
    const p3 = list[i + 2] || p2;
    for (let step = 0; step < steps; step++) {
      const t = step / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x:
          0.5 *
          (2 * p1.x +
            (-p0.x + p2.x) * t +
            (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y:
          0.5 *
          (2 * p1.y +
            (-p0.y + p2.y) * t +
            (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
            (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push({ x: list.at(-1).x, y: list.at(-1).y });
  return out;
}

function distance(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function length(points) {
  let total = 0;
  for (let i = 1; i < (points || []).length; i++) total += distance(points[i - 1], points[i]);
  return total;
}

// A dab is one soft round mark. A stroke is dabs placed close enough that they
// read as one line, never further apart than a quarter of their own width.
function dabs(points, { size = 8, opacity = 1, mode = "paint", seed = 1 } = {}) {
  const path = smooth(points);
  if (!path.length) return [];
  const width = clamp(Number(size) || 8, 1, 400);
  const alpha = clamp(Number(opacity) || 1, 0.02, 1);
  const out = [];
  const step = Math.max(0.5, width * (mode === "watercolour" ? 0.5 : 0.22));
  let random = seedNumber(seed);
  const next = () => {
    random = (random * 1103515245 + 12345) % 2147483648;
    return random / 2147483648;
  };
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1];
    const to = path[i];
    const span = distance(from, to);
    const count = Math.max(1, Math.ceil(span / step));
    for (let part = 0; part < count; part++) {
      const t = part / count;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      if (mode === "watercolour") {
        // Wet pigment: several wide, very faint marks per point, scattered, so
        // the edge is never a clean circle and the colour builds where the
        // brush passed more than once.
        for (let blot = 0; blot < 4; blot++) {
          out.push({
            x: x + (next() - 0.5) * width * 0.7,
            y: y + (next() - 0.5) * width * 0.7,
            r: width * (0.55 + next() * 0.55),
            alpha: alpha * (0.025 + next() * 0.03),
          });
        }
      } else {
        const taper = mode === "sketch" ? 0.55 + 0.45 * Math.sin(Math.PI * t) : 1;
        out.push({
          x,
          y,
          r: (width / 2) * taper,
          alpha: mode === "sketch" ? alpha * 0.9 : alpha,
        });
      }
    }
  }
  return out;
}

function seedNumber(seed) {
  const text = String(seed);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % 2147483647;
}

function hexToRgb(hex) {
  const text = String(hex || "").trim().replace(/^#/, "");
  const full =
    text.length === 3
      ? text
          .split("")
          .map((char) => char + char)
          .join("")
      : text;
  if (!/^[0-9a-f]{6}$/i.test(full)) return { r: 0, g: 0, b: 0 };
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

function mix(a, b, amount = 0.5) {
  const first = hexToRgb(a);
  const second = hexToRgb(b);
  const part = clamp(Number(amount) || 0, 0, 1);
  const blend = (x, y) => Math.round(x + (y - x) * part);
  return (
    "#" +
    [blend(first.r, second.r), blend(first.g, second.g), blend(first.b, second.b)]
      .map((value) => value.toString(16).padStart(2, "0"))
      .join("")
  );
}

// Flood fill over a flat RGBA buffer. Returns how many pixels changed, so a
// click on a closed shape reports the work it did and a click on nothing says
// nothing happened.
function floodFill(data, width, height, startX, startY, colour, tolerance = 24) {
  const x0 = Math.round(Number(startX));
  const y0 = Math.round(Number(startY));
  if (!(x0 >= 0 && y0 >= 0 && x0 < width && y0 < height)) return 0;
  const target = colourAt(data, width, x0, y0);
  const next = hexToRgb(colour);
  if (near(target, next, 0)) return 0;
  const seen = new Uint8Array(width * height);
  const stack = [[x0, y0]];
  let changed = 0;
  const limit = Math.min(tolerance, 120);
  while (stack.length) {
    const [x, y] = stack.pop();
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const index = y * width + x;
    if (seen[index]) continue;
    seen[index] = 1;
    const here = colourAt(data, width, x, y);
    if (!near(here, target, limit)) continue;
    const offset = index * 4;
    data[offset] = next.r;
    data[offset + 1] = next.g;
    data[offset + 2] = next.b;
    data[offset + 3] = 255;
    changed++;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return changed;
}

function colourAt(data, width, x, y) {
  const offset = (y * width + x) * 4;
  return { r: data[offset], g: data[offset + 1], b: data[offset + 2], a: data[offset + 3] };
}

function near(a, b, tolerance) {
  return (
    Math.abs(a.r - b.r) <= tolerance &&
    Math.abs(a.g - b.g) <= tolerance &&
    Math.abs(a.b - b.b) <= tolerance
  );
}

// What a saved drawing is called, and in which format. PNG is the default; a
// JPEG is there when he wants a smaller file.
const FORMATS = { png: "image/png", jpeg: "image/jpeg", jpg: "image/jpeg" };

function extensionFor(format) {
  const name = String(format || "png").toLowerCase();
  if (!FORMATS[name]) throw Error("A drawing saves as PNG or JPEG.");
  return name === "jpg" ? "jpeg" : name;
}

function fileName(stamp = new Date(), format = "png") {
  return (
    brand.name + "-drawing-" + localtime.stampText(stamp) + "." + extensionFor(format)
  );
}

// A stroke is a list of points; this is the shape the app sends and the shape
// this reads back, so nothing outside can slip a different kind of object in.
function readStroke(points, limit = 4000) {
  if (!Array.isArray(points)) throw Error("A stroke needs a list of points.");
  const out = [];
  for (const point of points.slice(0, limit)) {
    if (Array.isArray(point) && point.length >= 2) {
      const x = Number(point[0]);
      const y = Number(point[1]);
      if (Number.isFinite(x) && Number.isFinite(y)) out.push({ x, y });
      continue;
    }
    if (point && Number.isFinite(Number(point.x)) && Number.isFinite(Number(point.y)))
      out.push({ x: Number(point.x), y: Number(point.y) });
  }
  if (!out.length) throw Error("A stroke needs at least one point.");
  return out;
}

// The same object in the page and in a test.
if (typeof window !== "undefined") window.PaintCore = {
  MODES,
  dabs,
  smooth,
  length,
  hexToRgb,
  mix,
  floodFill,
  fileName,
  extensionFor,
  FORMATS,
  readStroke,
  clamp,
};

if (typeof module !== "undefined" && module.exports)
  module.exports = {
    MODES,
    dabs,
    smooth,
    length,
    hexToRgb,
    mix,
    floodFill,
    fileName,
    extensionFor,
    FORMATS,
    readStroke,
    clamp,
  };
