// Pure ASCII rendering maths. No DOM here, so it runs in Node tests too.

// Segmentation classes of the MediaPipe "selfie multiclass" model, in model order.
export const CLASSES = ['background', 'hair', 'body', 'face', 'clothes', 'other'];

// Character ramps go from empty to full ink.
export const RAMPS = {
  classic: ' .:-=+*#%@',
  blocks: ' ░▒▓█',
  binary: ' 01',
  dots: ' .·:•●',
};

// "Per part" mode: the model decides which ramp each cell uses.
export const PART_RAMPS = {
  background: ' .·',
  hair: ' ,;~/\\$',
  body: ' .:+xX',
  face: ' .:-=+*#%@',
  clothes: ' ░▒▓█',
  other: ' oO0',
};

export const GESTURES = {
  Open_Palm: 'huruf berikutnya',
  Thumb_Up: 'warna berikutnya',
  Thumb_Down: 'warna sebelumnya',
  Closed_Fist: 'bekukan gambar',
  Victory: 'jepret',
  Pointing_Up: 'garis tepi nyala / mati',
  ILoveYou: 'latar nyala / mati',
};

// Rows that keep the picture's shape when a glyph is `charAspect` (width / height).
export function gridSize(cols, srcW, srcH, charAspect = 0.6) {
  const c = Math.max(8, Math.round(cols));
  const rows = Math.max(4, Math.round((c * srcH / srcW) * charAspect));
  return { cols: c, rows };
}

// Rec. 709 luma, 0..1.
export function luma(r, g, b) {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

// Brightness / contrast / gamma on a 0..1 value.
export function tone(v, { contrast = 1, brightness = 0, gamma = 1 } = {}) {
  let x = (v - 0.5) * contrast + 0.5 + brightness;
  x = Math.min(1, Math.max(0, x));
  return Math.pow(x, gamma);
}

// Dark screen: bright pixels get dense glyphs. Paper screen: the other way round.
export function rampChar(ramp, v, invert = false) {
  const t = invert ? 1 - v : v;
  const i = Math.min(ramp.length - 1, Math.max(0, Math.floor(t * ramp.length)));
  return ramp[i];
}

// Sobel on a luma grid. Returns magnitude and an edge glyph per cell.
export function sobel(lum, cols, rows) {
  const mag = new Float32Array(cols * rows);
  const dir = new Array(cols * rows).fill('');
  const at = (x, y) => lum[Math.min(rows - 1, Math.max(0, y)) * cols + Math.min(cols - 1, Math.max(0, x))];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const gx = -at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)
        + at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1);
      const gy = -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)
        + at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
      const i = y * cols + x;
      mag[i] = Math.hypot(gx, gy);
      dir[i] = edgeChar(gx, gy);
    }
  }
  return { mag, dir };
}

// The edge runs across the gradient, so the glyph is turned 90 degrees from it.
// Screen y points down, so a positive slope on screen is '\'.
export function edgeChar(gx, gy) {
  let a = Math.atan2(gy, gx) * 180 / Math.PI; // gradient angle
  a = ((a % 180) + 180) % 180; // 0..180
  if (a < 22.5 || a >= 157.5) return '|';
  if (a < 67.5) return '/';
  if (a < 112.5) return '-';
  return '\\';
}

// Bresenham line between two cells; returns the cells it passes through.
export function line(x0, y0, x1, y1) {
  const out = [];
  let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (let guard = 0; guard < 4096; guard++) {
    out.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return out;
}

// Pairs of MediaPipe hand landmark indices that make the hand skeleton.
export const HAND_BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];
export const FINGER_TIPS = [4, 8, 12, 16, 20];

// Share of each class in a category mask (Uint8Array of class ids).
export function classShare(mask) {
  const counts = new Array(CLASSES.length).fill(0);
  for (let i = 0; i < mask.length; i++) {
    const k = mask[i];
    if (k < counts.length) counts[k]++;
  }
  const n = mask.length || 1;
  return counts.map(c => c / n);
}

// Builds the character grid. `cells` holds per-cell r,g,b and class id.
// Returns chars and a class id per cell (class -1 marks overlay glyphs).
export function buildGrid({ rgb, cls, cols, rows, mode = 'parts', ramp = RAMPS.classic,
  invert = false, toneOpts = {}, background = 'thin', edges = false, edgeThreshold = 0.9,
  phrase = 'ASCII MIRROR ' }) {
  const n = cols * rows;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = tone(luma(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]), toneOpts);
  const chars = new Array(n);
  const ed = edges ? sobel(lum, cols, rows) : null;
  let p = 0;
  for (let i = 0; i < n; i++) {
    const k = cls ? cls[i] : 1;
    const isBg = cls && k === 0;
    if (isBg && background === 'off') { chars[i] = ' '; continue; }
    let ch;
    if (ed && ed.mag[i] > edgeThreshold && !isBg) ch = ed.dir[i];
    else if (mode === 'parts') ch = rampChar(PART_RAMPS[CLASSES[k]] || ramp, lum[i], invert);
    else if (mode === 'phrase') {
      if (isBg) ch = rampChar(' .', lum[i], invert);
      else {
        const v = invert ? 1 - lum[i] : lum[i];
        ch = v < 0.12 ? ' ' : phrase[p++ % phrase.length];
      }
    } else ch = rampChar(ramp, lum[i], invert);
    if (isBg && background === 'thin' && ch !== ' ') {
      // thin background: keep only a sparse checker of it
      const x = i % cols, y = (i / cols) | 0;
      if ((x + y * 3) % 4 !== 0) ch = ' ';
    }
    chars[i] = ch;
  }
  return { chars, lum };
}

// Plain-text export, one line per row, trailing spaces trimmed.
export function toText(chars, cols, rows) {
  const lines = [];
  for (let y = 0; y < rows; y++) lines.push(chars.slice(y * cols, (y + 1) * cols).join('').replace(/\s+$/, ''));
  return lines.join('\n');
}

// Holding a gesture for `holdMs` fires its action once; it re-arms when the hand changes.
export class GestureHold {
  constructor(holdMs = 700, minScore = 0.6) {
    this.holdMs = holdMs; this.minScore = minScore;
    this.name = 'None'; this.since = 0; this.fired = false;
  }
  update(name, score, now) {
    if (!name || name === 'None' || score < this.minScore) name = 'None';
    if (name !== this.name) { this.name = name; this.since = now; this.fired = false; }
    const progress = this.name === 'None' ? 0 : Math.min(1, (now - this.since) / this.holdMs);
    let fire = null;
    if (progress >= 1 && !this.fired) { this.fired = true; fire = this.name; }
    return { name: this.name, progress, fire };
  }
}
