// A picture into a line drawing, without asking a model to guess points.
//
// The pipeline is fixed and runs the same way every time: take the picture's
// pixels, find the edges, thin them to a one-pixel skeleton, walk the skeleton
// into ordered paths, drop the points a line does not need, and hand back paths
// on the same 0-1000 grid the rest of the app uses. A model choosing the
// reference and the canvas is reliable; a model inventing coordinates is not.
//
// Everything here is a pure function over plain arrays, so it can be tested
// without a screen, a window or a brush.

// BGRA bytes, as Electron hands them over, to one brightness per pixel.
function grayscale(bitmap, width, height) {
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const b = bitmap[p] || 0;
    const g = bitmap[p + 1] || 0;
    const r = bitmap[p + 2] || 0;
    // Rec. 601 luma, integer arithmetic.
    gray[i] = (r * 77 + g * 150 + b * 29) >> 8;
  }
  return gray;
}

// Sobel magnitude, thresholded against the picture's own contrast so a light
// sketch on white paper and a dark photo both work.
function edges(gray, width, height) {
  const magnitude = new Uint16Array(width * height);
  let total = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const tl = gray[i - width - 1],
        tc = gray[i - width],
        tr = gray[i - width + 1];
      const ml = gray[i - 1],
        mr = gray[i + 1];
      const bl = gray[i + width - 1],
        bc = gray[i + width],
        br = gray[i + width + 1];
      const gx = tr + 2 * mr + br - (tl + 2 * ml + bl);
      const gy = bl + 2 * bc + br - (tl + 2 * tc + tr);
      const m = Math.min(1020, Math.abs(gx) + Math.abs(gy));
      magnitude[i] = m;
      total += m;
    }
  }
  const mean = total / Math.max(1, (width - 2) * (height - 2));
  const threshold = Math.max(48, Math.min(320, Math.round(mean * 1.6)));
  const binary = new Uint8Array(width * height);
  for (let i = 0; i < binary.length; i++)
    binary[i] = magnitude[i] >= threshold ? 1 : 0;
  return binary;
}

// Zhang-Suen thinning: a two-pixel wide edge becomes one pixel wide, which is
// what a pen does and what a walkable path needs.
function thin(binary, width, height) {
  const grid = Uint8Array.from(binary);
  const at = (x, y) =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : grid[y * width + x];
  let changed = true;
  let passes = 0;
  while (changed && passes < 40) {
    changed = false;
    passes += 1;
    for (const step of [0, 1]) {
      const remove = [];
      for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
          if (!grid[y * width + x]) continue;
          const p2 = at(x, y - 1),
            p3 = at(x + 1, y - 1),
            p4 = at(x + 1, y),
            p5 = at(x + 1, y + 1),
            p6 = at(x, y + 1),
            p7 = at(x - 1, y + 1),
            p8 = at(x - 1, y),
            p9 = at(x - 1, y - 1);
          const neighbours = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
          let count = 0;
          for (let i = 0; i < 8; i++) count += neighbours[i];
          if (count < 2 || count > 6) continue;
          let transitions = 0;
          for (let i = 0; i < 8; i++)
            if (!neighbours[i] && neighbours[i + 1]) transitions += 1;
          if (transitions !== 1) continue;
          const first = step === 0 ? p2 * p4 * p6 : p2 * p4 * p8;
          const second = step === 0 ? p4 * p6 * p8 : p2 * p6 * p8;
          if (first || second) continue;
          remove.push(y * width + x);
        }
      }
      if (remove.length) changed = true;
      for (const i of remove) grid[i] = 0;
    }
  }
  return grid;
}

const STEPS = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

function degree(skeleton, width, height, x, y) {
  let n = 0;
  for (const [dx, dy] of STEPS) {
    const nx = x + dx,
      ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
    if (skeleton[ny * width + nx]) n += 1;
  }
  return n;
}

// Walk the skeleton into ordered paths. Endpoints first, then junctions, then
// whatever is left, which is how a closed loop gets walked at all.
function trace(skeleton, width, height) {
  const seen = new Uint8Array(width * height);
  const paths = [];
  const order = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!skeleton[i]) continue;
      order.push({ x, y, degree: degree(skeleton, width, height, x, y) });
    }
  }
  const starts = [
    ...order.filter((p) => p.degree === 1),
    ...order.filter((p) => p.degree > 2),
    ...order,
  ];
  for (const start of starts) {
    const first = start.y * width + start.x;
    if (seen[first]) continue;
    const path = [];
    let x = start.x,
      y = start.y;
    let dx = 0,
      dy = 0;
    for (;;) {
      const i = y * width + x;
      if (seen[i]) break;
      seen[i] = 1;
      path.push([x, y]);
      let best = null;
      let bestScore = -Infinity;
      for (const [sx, sy] of STEPS) {
        const nx = x + sx,
          ny = y + sy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        if (!skeleton[ny * width + nx] || seen[ny * width + nx]) continue;
        // Keep going the way the line was already going when there is a
        // choice, so a path does not zigzag between two branches.
        const score = dx || dy ? sx * dx + sy * dy : 0;
        if (score > bestScore) {
          bestScore = score;
          best = [nx, ny, sx, sy];
        }
      }
      if (!best) break;
      x = best[0];
      y = best[1];
      dx = best[2];
      dy = best[3];
    }
    if (path.length >= 4) paths.push(path);
  }
  return paths.sort((a, b) => b.length - a.length);
}

// Ramer-Douglas-Peucker: a straight run of pixels is two points, not forty.
function simplify(points, epsilon = 1.4) {
  if (points.length < 3) return points.slice();
  const first = points[0];
  const last = points[points.length - 1];
  const dx = last[0] - first[0];
  const dy = last[1] - first[1];
  const length = Math.hypot(dx, dy);
  let worst = 0;
  let at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const distance = length
      ? Math.abs(dy * (x - first[0]) - dx * (y - first[1])) / length
      : Math.hypot(x - first[0], y - first[1]);
    if (distance > worst) {
      worst = distance;
      at = i;
    }
  }
  if (worst <= epsilon) return [first, last];
  return [
    ...simplify(points.slice(0, at + 1), epsilon).slice(0, -1),
    ...simplify(points.slice(at), epsilon),
  ];
}

// Dark ink on light paper: the strokes themselves, not their two edges. Line
// art is the case that matters here, and tracing the ink gives one path per
// stroke instead of a path down each side of it.
function ink(gray, width, height) {
  let total = 0;
  let light = 0;
  for (let i = 0; i < gray.length; i++) {
    total += gray[i];
    if (gray[i] > 200) light += 1;
  }
  const mean = total / Math.max(1, gray.length);
  let variance = 0;
  for (let i = 0; i < gray.length; i++) {
    const d = gray[i] - mean;
    variance += d * d;
  }
  const deviation = Math.sqrt(variance / Math.max(1, gray.length));
  const threshold = Math.max(60, Math.min(200, Math.round(mean - deviation * 0.6)));
  const binary = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) binary[i] = gray[i] < threshold ? 1 : 0;
  return { binary, threshold, lightShare: light / Math.max(1, gray.length) };
}

// The whole pipeline: pixels in, paths on the 0-1000 grid out, longest first,
// with a hard cap on the total so one drawing cannot run for minutes. Line art
// is traced from its ink; a photograph is traced from its edges, because ink
// thresholding a photo turns it into a black rectangle.
function pathsFromBitmap(
  bitmap,
  width,
  height,
  { maxPoints = 2400, mode = "auto", minLength = 6 } = {},
) {
  if (!width || !height) return [];
  const gray = grayscale(bitmap, width, height);
  const marked = ink(gray, width, height);
  const useInk = mode === "ink" || (mode === "auto" && marked.lightShare > 0.55);
  const skeleton = thin(
    useInk ? marked.binary : edges(gray, width, height),
    width,
    height,
  );
  const paths = trace(skeleton, width, height).filter(
    (path) => path.length >= minLength,
  );
  const scaled = [];
  let budget = maxPoints;
  for (const path of paths) {
    if (budget <= 2) break;
    const points = simplify(path).map(([x, y]) => [
      Math.round((x / (width - 1)) * 1000),
      Math.round((y / (height - 1)) * 1000),
    ]);
    if (points.length < 2) continue;
    const take = points.slice(0, Math.max(2, budget));
    scaled.push(take);
    budget -= take.length;
  }
  return scaled;
}

module.exports = {
  ink,
  grayscale,
  edges,
  thin,
  trace,
  simplify,
  pathsFromBitmap,
};
