// Shadow Studio: the drawing app that lives inside Shadow. A person can draw in
// it with a mouse or a pen, and Shadow can draw in it too, through the same
// controls it shows, so what it draws is a real stroke on a real canvas and
// never a guess about where a button is.
//
// Everything a control does has a name (data-act). Shadow reads that map and
// can either press the control or call the same action directly.
const core = window.PaintCore;
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d", { willReadFrequently: true });
const paper = getComputedStyle(document.documentElement).getPropertyValue("--paper").trim() || "#fbfaf7";

const state = {
  mode: "sketch",
  erase: false,
  format: "png",
  quality: 0.92,
  colour: "#1b1b1f",
  size: 8,
  opacity: 1,
  strokes: 0,
};

const undo = [];
const redo = [];
const MAX_HISTORY = 30;

function snapshot() {
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function pushHistory() {
  try {
    undo.push(snapshot());
    if (undo.length > MAX_HISTORY) undo.shift();
    redo.length = 0;
    paintButtons();
  } catch {}
}

function restore(image) {
  if (!image) return false;
  ctx.putImageData(image, 0, 0);
  return true;
}

function paintButtons() {
  const erase = document.getElementById("erase");
  if (erase) erase.setAttribute("aria-pressed", String(state.erase));
  const undoButton = document.getElementById("undo");
  const redoButton = document.getElementById("redo");
  if (undoButton) undoButton.disabled = !undo.length;
  if (redoButton) redoButton.disabled = !redo.length;
  for (const button of document.querySelectorAll("[data-mode]"))
    button.setAttribute("aria-pressed", String(button.dataset.mode === state.mode));
  const colour = document.getElementById("colour");
  if (colour && colour.value.toLowerCase() !== state.colour.toLowerCase())
    colour.value = state.colour;
  const size = document.getElementById("size");
  if (size && Number(size.value) !== state.size) size.value = String(state.size);
}

function status(text) {
  const line = document.getElementById("status");
  if (line) line.textContent = text;
}

function drawDabs(marks, colour, composite) {
  ctx.save();
  ctx.globalCompositeOperation = composite || "source-over";
  for (const mark of marks) {
    ctx.globalAlpha = mark.alpha;
    const gradient = ctx.createRadialGradient(mark.x, mark.y, 0, mark.x, mark.y, mark.r);
    gradient.addColorStop(0, colour);
    gradient.addColorStop(0.7, colour);
    gradient.addColorStop(1, "transparent");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(mark.x, mark.y, mark.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawStroke(points, options = {}) {
  const mode = options.mode || state.mode;
  const colour = options.colour || state.colour;
  const size = Number(options.size) || state.size;
  const opacity = options.opacity === undefined ? state.opacity : Number(options.opacity);
  const path = core.smooth(points);
  if (!path.length) return 0;

  // The eraser is a brush that takes away instead of putting down: the same
  // path, drawn in the paper's own colour. It used to punch transparency
  // through the picture instead, which the screen hid and a saved picture did
  // not: a JPEG has no transparency and filled the erased area with black, and
  // a PNG saved holes where the paper shows.
  if (state.erase) {
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.strokeStyle = paper;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = size;
    ctx.beginPath();
    ctx.moveTo(path[0].x, path[0].y);
    for (let i = 1; i < path.length; i++) ctx.lineTo(path[i].x, path[i].y);
    ctx.stroke();
    ctx.restore();
    state.strokes++;
    return path.length;
  }

  if (mode === "watercolour") {
    // Wet pigment: many faint, wide, scattered marks. Drawn one over another
    // they deepen where the brush lingered, which is what a wash does.
    // A wide, blurred underlay first: that is the wet halo a wash leaves on
    // paper. Then the pigment marks on top of it.
    ctx.save();
    ctx.globalAlpha = Math.min(0.12, opacity * 0.12);
    ctx.strokeStyle = colour;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = size * 1.7;
    ctx.filter = "blur(" + Math.max(3, Math.round(size / 5)) + "px)";
    ctx.beginPath();
    ctx.moveTo(path[0].x, path[0].y);
    for (let i = 1; i < path.length; i++) ctx.lineTo(path[i].x, path[i].y);
    ctx.stroke();
    ctx.restore();
    const marks = core.dabs(points, { size, opacity, mode, seed: state.strokes });
    drawDabs(marks, colour, "source-over");
    state.strokes++;
    return marks.length;
  }

  // Sketch and paint are lines, not a row of dots: one path, round ends and
  // round joins, so a curve is a curve and not a chain of beads.
  ctx.save();
  ctx.globalAlpha = Math.min(1, opacity);
  ctx.strokeStyle = colour;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (mode === "sketch") {
    // A pencil is lighter where the hand moves fast: the line narrows in the
    // middle of a quick stroke and thickens where it slows down.
    for (let i = 1; i < path.length; i++) {
      const t = i / Math.max(1, path.length - 1);
      ctx.lineWidth = Math.max(0.6, size * (0.55 + 0.45 * Math.sin(Math.PI * t)));
      ctx.beginPath();
      ctx.moveTo(path[i - 1].x, path[i - 1].y);
      ctx.lineTo(path[i].x, path[i].y);
      ctx.stroke();
    }
  } else {
    ctx.lineWidth = size;
    ctx.beginPath();
    ctx.moveTo(path[0].x, path[0].y);
    for (let i = 1; i < path.length; i++) ctx.lineTo(path[i].x, path[i].y);
    ctx.stroke();
  }
  ctx.restore();
  state.strokes++;
  return path.length;
}

function fillAt(x, y, colour = state.colour, tolerance = 28) {
  const image = snapshot();
  const changed = core.floodFill(
    image.data,
    canvas.width,
    canvas.height,
    x,
    y,
    colour,
    tolerance,
  );
  if (changed) ctx.putImageData(image, 0, 0);
  return changed;
}

function clearPaper() {
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
  state.strokes = 0;
}

// The sheet is the window it is shown in. The canvas used to be a fixed
// 1400x900 inside whatever window it got, so on a laptop the bottom and the
// right of the paper sat outside the screen where nothing could be drawn on
// them. The bitmap is the size of the space it is given, in device pixels, and
// every pointer position is mapped into that same space.
function fit() {
  // A stroke being drawn belongs to the old sheet: it is finished where it was
  // rather than carried into a sheet with different coordinates.
  if (drawing) endStroke();
  const box = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(240, Math.round((box.width || canvas.width) * ratio));
  const height = Math.max(180, Math.round((box.height || canvas.height) * ratio));
  if (canvas.width === width && canvas.height === height) return;
  // What is already drawn is kept, scaled into the new sheet.
  let before = null;
  if (canvas.width && canvas.height) {
    before = document.createElement("canvas");
    before.width = canvas.width;
    before.height = canvas.height;
    before.getContext("2d").drawImage(canvas, 0, 0);
  }
  // The stroke count is what the watercolour seed comes from and what state()
  // reports; a resize keeps the drawing, so it keeps the count with it.
  const strokes = state.strokes;
  canvas.width = width;
  canvas.height = height;
  clearPaper();
  state.strokes = strokes;
  if (before)
    ctx.drawImage(before, 0, 0, before.width, before.height, 0, 0, width, height);
  rescaleHistory();
  if (typeof paintButtons === "function") paintButtons();
}

// Undo keeps pictures of the sheet as it was; a resize rescales them rather
// than dropping them, so undo still works after the window changes size.
function rescaleHistory() {
  const rescale = (image) => {
    if (!image || image.width === canvas.width) return image;
    const temp = document.createElement("canvas");
    temp.width = image.width;
    temp.height = image.height;
    temp.getContext("2d").putImageData(image, 0, 0);
    const out = document.createElement("canvas");
    out.width = canvas.width;
    out.height = canvas.height;
    const outCtx = out.getContext("2d");
    outCtx.drawImage(temp, 0, 0, out.width, out.height);
    return outCtx.getImageData(0, 0, out.width, out.height);
  };
  for (let i = 0; i < undo.length; i++) undo[i] = rescale(undo[i]);
  for (let i = 0; i < redo.length; i++) redo[i] = rescale(redo[i]);
}

// Where the pointer is on the sheet, in the sheet's own pixels, and never off
// it: a drag that leaves the window stops at the edge instead of recording
// points on paper nobody can see.
function clampToSheet(point) {
  return {
    x: Math.max(0, Math.min(canvas.width, Number.isFinite(point.x) ? point.x : 0)),
    y: Math.max(0, Math.min(canvas.height, Number.isFinite(point.y) ? point.y : 0)),
  };
}

function pointAt(event) {
  const box = canvas.getBoundingClientRect();
  const x =
    box.width && Number.isFinite(event.clientX)
      ? ((event.clientX - box.left) * canvas.width) / box.width
      : event.offsetX;
  const y =
    box.height && Number.isFinite(event.clientY)
      ? ((event.clientY - box.top) * canvas.height) / box.height
      : event.offsetY;
  return clampToSheet({
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
  });
}

// A pointer draws; a pen's pressure is not available everywhere, so the speed
// of the hand sets the width for a sketch instead.
let drawing = null;
canvas.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  // A pointer the browser has already forgotten cannot be captured, and a
  // refused capture must not cost the person the stroke they just started.
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {}
  pushHistory();
  drawing = {
    points: [pointAt(event)],
    drawn: 1,
    last: event.timeStamp || performance.now(),
    colour: state.colour,
    mode: state.mode,
    size: state.size,
    opacity: state.opacity,
  };
  drawStroke(drawing.points, drawing);
});
canvas.addEventListener("pointermove", (event) => {
  if (!drawing) return;
  // A fast hand produces several positions between two frames. The browser
  // hands them over together, and drawing all of them is what keeps the line
  // under the cursor instead of jumping ahead in long straight pieces.
  const batch =
    typeof event.getCoalescedEvents === "function"
      ? event.getCoalescedEvents()
      : [];
  const positions = batch.length ? batch : [event];
  for (const position of positions) {
    const point = pointAt(position);
    const now = position.timeStamp || performance.now();
    const speed =
      Math.hypot(point.x - drawing.points.at(-1).x, point.y - drawing.points.at(-1).y) /
      Math.max(1, now - drawing.last);
    drawing.last = now;
    if (drawing.mode === "sketch") {
      const target = drawing.size;
      drawing.size = Math.max(1, Math.min(120, target * 0.75 + (6 / (speed + 0.6)) * 0.25));
    }
    drawing.points.push(point);
  }
  if (drawing.points.length > 1) {
    // From the last point already on the sheet to the newest, so the stroke
    // carries on from where it was rather than being redrawn in pieces.
    const from = Math.max(0, drawing.drawn - 1);
    drawStroke(drawing.points.slice(from), drawing);
    drawing.drawn = drawing.points.length;
  }
});
function endStroke() {
  if (!drawing) return;
  drawing = null;
  paintButtons();
}
canvas.addEventListener("pointerup", endStroke);
canvas.addEventListener("pointercancel", endStroke);
window.addEventListener("resize", fit);
// The toolbar wraps to a second line on a narrow window, which changes the
// space left for the sheet without a window resize. The sheet follows its own
// box so the bitmap and the pixels on screen never disagree.
if (typeof ResizeObserver === "function")
  new ResizeObserver(() => fit()).observe(canvas);
fit();

// The controls, by hand.
for (const button of document.querySelectorAll("[data-mode]"))
  button.addEventListener("click", () => {
    state.erase = false;
    state.mode = button.dataset.mode;
    paintButtons();
    status("Drawing style: " + button.textContent.trim());
  });
document.getElementById("erase").addEventListener("click", () => {
  state.erase = !state.erase;
  paintButtons();
  status(state.erase ? "Eraser" : "Drawing");
});
document.getElementById("colour").addEventListener("input", (event) => {
  state.colour = event.target.value;
});
document.getElementById("size").addEventListener("input", (event) => {
  state.size = Number(event.target.value) || 8;
});
document.getElementById("opacity").addEventListener("input", (event) => {
  state.opacity = Math.max(0.05, Number(event.target.value) / 100);
});
document.getElementById("undo").addEventListener("click", () => {
  const image = undo.pop();
  if (!image) return;
  redo.push(snapshot());
  restore(image);
  paintButtons();
  status("Undone");
});
document.getElementById("redo").addEventListener("click", () => {
  const image = redo.pop();
  if (!image) return;
  undo.push(snapshot());
  restore(image);
  paintButtons();
  status("Redone");
});
document.getElementById("clear").addEventListener("click", () => {
  pushHistory();
  clearPaper();
  status("Cleared");
});
document.getElementById("format").addEventListener("change", (event) => {
  state.format = event.target.value === "jpeg" ? "jpeg" : "png";
  document.getElementById("qualityRow").hidden = state.format !== "jpeg";
  status(state.format === "jpeg" ? "Saving as JPEG" : "Saving as PNG");
});
document.getElementById("quality").addEventListener("input", (event) => {
  state.quality = Math.max(0.4, Number(event.target.value) / 100);
});
document.getElementById("save").addEventListener("click", () => {
  window.STUDIO.save();
});

const SWATCHES = ["#1b1b1f", "#e5484d", "#f2a900", "#2f9e44", "#2b6cb0", "#6d5bd0", "#d6336c", "#8a5a2b"];
const swatchBox = document.getElementById("swatches");
for (const colour of SWATCHES) {
  const button = document.createElement("button");
  button.type = "button";
  button.style.background = colour;
  button.title = colour;
  button.dataset.act = "colour:" + colour;
  button.addEventListener("click", () => {
    state.colour = colour;
    paintButtons();
  });
  swatchBox.append(button);
}

// What Shadow calls. Every action here is the same one the button does, so the
// app cannot behave differently for a hand and for Shadow.
window.STUDIO = {
  state: () => ({ ...state, width: canvas.width, height: canvas.height }),

  controls() {
    const list = [];
    for (const element of document.querySelectorAll("[data-act]")) {
      const rect = element.getBoundingClientRect();
      list.push({
        act: element.dataset.act,
        label: (element.textContent || element.value || element.title || "").trim().slice(0, 60),
        x: Math.round(rect.x + rect.width / 2),
        y: Math.round(rect.y + rect.height / 2),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      });
    }
    return list;
  },

  apply(command = {}) {
    const act = String(command.act || "");
    try {
      if (act === "erase") {
        state.erase = command.on === undefined ? !state.erase : Boolean(command.on);
        paintButtons();
        return { ok: true, erase: state.erase };
      }
      if (act === "mode") {
        if (!core.MODES.includes(command.mode)) throw Error("That is not a drawing style.");
        state.mode = command.mode;
        state.erase = false;
        paintButtons();
        return { ok: true, mode: state.mode };
      }
      if (act === "colour") {
        state.colour = String(command.colour || state.colour);
        paintButtons();
        return { ok: true, colour: state.colour };
      }
      if (act === "size") {
        state.size = core.clamp(Number(command.size) || state.size, 1, 400);
        paintButtons();
        return { ok: true, size: state.size };
      }
      if (act === "opacity") {
        state.opacity = core.clamp(Number(command.opacity) || state.opacity, 0.05, 1);
        return { ok: true, opacity: state.opacity };
      }
      if (act === "stroke") {
        // Shadow's strokes stay on the paper for the same reason a hand's do:
        // anything outside it is a mark nobody can see.
        const points = core.readStroke(command.points).map(clampToSheet);
        pushHistory();
        const marks = drawStroke(points, {
          mode: command.mode || state.mode,
          colour: command.colour || state.colour,
          size: command.size,
          opacity: command.opacity,
        });
        paintButtons();
        return { ok: true, marks, strokes: state.strokes };
      }
      if (act === "fill") {
        pushHistory();
        const changed = fillAt(
          Number(command.x),
          Number(command.y),
          command.colour || state.colour,
          Number.isFinite(Number(command.tolerance)) ? Number(command.tolerance) : 28,
        );
        paintButtons();
        return { ok: true, changed };
      }
      if (act === "undo") {
        const image = undo.pop();
        if (!image) return { ok: false, reason: "Nothing to undo." };
        redo.push(snapshot());
        restore(image);
        paintButtons();
        return { ok: true };
      }
      if (act === "redo") {
        const image = redo.pop();
        if (!image) return { ok: false, reason: "Nothing to redo." };
        undo.push(snapshot());
        restore(image);
        paintButtons();
        return { ok: true };
      }
      if (act === "clear") {
        pushHistory();
        clearPaper();
        return { ok: true };
      }
      if (act === "format") {
        state.format = core.extensionFor(command.format);
        document.getElementById("format").value = state.format;
        document.getElementById("qualityRow").hidden = state.format !== "jpeg";
        return { ok: true, format: state.format };
      }
      if (act === "quality") {
        state.quality = Math.max(0.4, Math.min(1, Number(command.quality) || state.quality));
        document.getElementById("quality").value = String(Math.round(state.quality * 100));
        return { ok: true, quality: state.quality };
      }
      if (act === "snapshot") {
        const jpeg = state.format === "jpeg";
        return {
          ok: true,
          data: jpeg
            ? canvas.toDataURL("image/jpeg", state.quality)
            : canvas.toDataURL("image/png"),
          format: state.format,
        };
      }
      if (act === "save") {
        window.STUDIO.save();
        return { ok: true };
      }
      throw Error("That is not something this app can do: " + act);
    } catch (error) {
      return { ok: false, reason: error.message };
    }
  },

  save() {
    const jpeg = state.format === "jpeg";
    const data = jpeg
      ? canvas.toDataURL("image/jpeg", state.quality)
      : canvas.toDataURL("image/png");
    if (!window.studioSave) {
      status("Saving needs the app window.");
      return Promise.resolve({ ok: false });
    }
    return window.studioSave({ dataUrl: data, format: state.format })
      .then((answer) => {
        status(answer && answer.path ? "Saved to " + answer.path : "Could not save.");
        return answer;
      })
      .catch(() => {
        status("Could not save.");
        return { ok: false };
      });
  },
};

clearPaper();
paintButtons();
status("Ready");
