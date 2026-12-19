// Is there really a canvas under the pointer?
//
// Drawing blind is how a stray click lands on a toolbar, a tab or a button. So
// before anything is drawn, the window in front is looked at: a canvas is a
// large area of one colour, and a toolbar, a ribbon or a page of text is not.
// If no such area is found, nothing is drawn at all and the reason is said out
// loud. Everything here is a pure function over pixels, so it can be tested
// without a screen.

// One brightness-and-colour bucket per pixel, coarse enough that anti-aliasing
// and a soft shadow do not split one canvas into many.
function bucket(bitmap, width, index) {
  const p = index * 4;
  const b = bitmap[p] || 0;
  const g = bitmap[p + 1] || 0;
  const r = bitmap[p + 2] || 0;
  return ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
}

// The share of the area that is one colour. A blank Paint canvas is one; a
// ribbon, a photo, or a page of text is not.
function uniformity(bitmap, width, rect, step = 4) {
  const counts = new Map();
  let total = 0;
  for (let y = rect.y; y < rect.y + rect.height; y += step) {
    for (let x = rect.x; x < rect.x + rect.width; x += step) {
      const key = bucket(bitmap, width, y * width + x);
      counts.set(key, (counts.get(key) || 0) + 1);
      total += 1;
    }
  }
  if (!total) return 0;
  let best = 0;
  for (const count of counts.values()) if (count > best) best = count;
  return best / total;
}

function inset(rect, by) {
  return {
    x: rect.x + by,
    y: rect.y + by,
    width: Math.max(0, rect.width - by * 2),
    height: Math.max(0, rect.height - by * 2),
  };
}

// Try the whole client area, then with the top band cut away (a ribbon), then
// with the bottom band cut away (a status bar). The first that reads as one
// colour is the canvas, and it is handed back already inset so no stroke starts
// on its very edge.
function findCanvas({
  bitmap,
  width,
  height,
  client,
  minimum = 0.92,
  least = 240,
  step = 4,
  margin = 6,
}) {
  if (!bitmap || !width || !height) return { ok: false, reason: "no_picture" };
  if (!client || client.width < least || client.height < least)
    return { ok: false, reason: "too_small" };
  const bands = [
    { top: 0, bottom: 0 },
    { top: 96, bottom: 0 },
    { top: 120, bottom: 0 },
    { top: 0, bottom: 48 },
    { top: 96, bottom: 48 },
    { top: 120, bottom: 48 },
  ];
  for (const band of bands) {
    const rect = {
      x: Math.max(0, client.x),
      y: Math.max(0, client.y + band.top),
      width: Math.min(width - client.x, client.width),
      height: Math.min(height - client.y - band.top - band.bottom, client.height - band.top - band.bottom),
    };
    if (rect.width < least || rect.height < least) continue;
    if (uniformity(bitmap, width, rect, step) >= minimum)
      return { ok: true, rect: inset(rect, margin), band, uniformity: uniformity(bitmap, width, rect, step) };
  }
  return { ok: false, reason: "not_one_colour" };
}

// Every point of a stroke inside the canvas, or the stroke does not happen.
function insideCanvas(points, rect) {
  for (const point of points) {
    if (
      point.x < rect.x ||
      point.y < rect.y ||
      point.x > rect.x + rect.width ||
      point.y > rect.y + rect.height
    )
      return false;
  }
  return true;
}

function clipToCanvas(points, rect) {
  return points.map((point) => ({
    x: Math.min(Math.max(point.x, rect.x), rect.x + rect.width),
    y: Math.min(Math.max(point.y, rect.y), rect.y + rect.height),
  }));
}

module.exports = { findCanvas, insideCanvas, clipToCanvas, uniformity, inset };
