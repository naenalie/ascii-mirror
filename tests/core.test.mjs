import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gridSize, luma, tone, rampChar, edgeChar, sobel, line, classShare,
  buildGrid, toText, GestureHold, RAMPS,
} from '../js/ascii-core.js';

test('grid keeps the picture shape for tall glyphs', () => {
  assert.deepEqual(gridSize(100, 640, 480, 0.5), { cols: 100, rows: 38 });
  assert.equal(gridSize(2, 640, 480).cols, 8);
});

test('luma and tone stay in 0..1', () => {
  assert.ok(Math.abs(luma(255, 255, 255) - 1) < 1e-9);
  assert.equal(luma(0, 0, 0), 0);
  assert.equal(tone(0.5, { contrast: 3 }), 0.5);
  assert.equal(tone(0.9, { contrast: 3 }), 1);
  assert.equal(tone(0.1, { brightness: -1 }), 0);
});

test('ramp picks ends and inverts', () => {
  assert.equal(rampChar(RAMPS.classic, 0), ' ');
  assert.equal(rampChar(RAMPS.classic, 1), '@');
  assert.equal(rampChar(RAMPS.classic, 1, true), ' ');
});

test('edge glyph runs across the gradient', () => {
  assert.equal(edgeChar(1, 0), '|');
  assert.equal(edgeChar(0, 1), '-');
  assert.equal(edgeChar(1, 1), '/');
  assert.equal(edgeChar(-1, 1), '\\');
});

test('sobel finds a vertical edge', () => {
  const cols = 6, rows = 4;
  const lum = new Float32Array(cols * rows).map((_, i) => (i % cols) >= 3 ? 1 : 0);
  const { mag, dir } = sobel(lum, cols, rows);
  assert.ok(mag[1 * cols + 2] > 1);
  assert.equal(dir[1 * cols + 2], '|');
  assert.equal(mag[1 * cols + 0], 0);
});

test('bresenham line covers both ends without gaps', () => {
  const pts = line(0, 0, 5, 2);
  assert.deepEqual(pts[0], [0, 0]);
  assert.deepEqual(pts.at(-1), [5, 2]);
  for (let i = 1; i < pts.length; i++) {
    assert.ok(Math.abs(pts[i][0] - pts[i - 1][0]) <= 1 && Math.abs(pts[i][1] - pts[i - 1][1]) <= 1);
  }
});

test('class share sums to one', () => {
  const s = classShare(Uint8Array.from([0, 0, 3, 4]));
  assert.deepEqual(s, [0.5, 0, 0, 0.25, 0.25, 0]);
});

test('background off leaves blanks, person keeps glyphs', () => {
  const cols = 2, rows = 1;
  const rgb = Uint8Array.from([255, 255, 255, 255, 255, 255]);
  const { chars } = buildGrid({ rgb, cls: Uint8Array.from([0, 3]), cols, rows, background: 'off' });
  assert.deepEqual(chars, [' ', '@']);
});

test('phrase mode spells the phrase across the person', () => {
  const cols = 4, rows = 1;
  const rgb = new Uint8Array(12).fill(200);
  const { chars } = buildGrid({ rgb, cls: Uint8Array.from([3, 3, 3, 3]), cols, rows, mode: 'phrase', phrase: 'HI' });
  assert.equal(chars.join(''), 'HIHI');
});

test('text export trims line ends', () => {
  assert.equal(toText(['a', ' ', ' ', 'b', 'c', ' '], 3, 2), 'a\nbc');
});

test('gesture fires once after the hold', () => {
  const h = new GestureHold(500, 0.5);
  assert.equal(h.update('Victory', 0.9, 0).fire, null);
  assert.equal(h.update('Victory', 0.9, 300).fire, null);
  assert.equal(h.update('Victory', 0.9, 520).fire, 'Victory');
  assert.equal(h.update('Victory', 0.9, 900).fire, null);
  assert.equal(h.update('Victory', 0.2, 950).name, 'None');
  h.update('Victory', 0.9, 1000);
  assert.equal(h.update('Victory', 0.9, 1600).fire, 'Victory');
});
