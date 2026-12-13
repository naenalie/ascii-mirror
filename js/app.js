import {
  CLASSES, RAMPS, PART_RAMPS, GESTURES, HAND_BONES, FINGER_TIPS,
  gridSize, buildGrid, classShare, line, toText, GestureHold,
} from './ascii-core.js?v=2';
import { createSegmenter, createHands, segment, recognize } from './ai.js?v=5';

const $ = id => document.getElementById(id);

// ---------- colour themes (palette from gwen's matcha cafe poster reference) ----------
const CREAM = '#fdf6c8', BUTTER = '#f4e389', PINK = '#ff95a5', LETTUCE = '#92b163', FOREST = '#346049', DEEP = '#04270f';
const THEMES = [
  { id: 'matcha', name: 'Matcha', bg: DEEP, invert: false, ink: BUTTER, overlay: PINK,
    parts: { background: FOREST, hair: LETTUCE, body: BUTTER, face: PINK, clothes: CREAM, other: '#c4dd8c' } },
  { id: 'strawberry', name: 'Stroberi', bg: PINK, invert: true, ink: DEEP, overlay: CREAM,
    parts: { background: '#ffd3d9', hair: DEEP, body: '#2d5a3f', face: DEEP, clothes: '#1d4a30', other: '#5f7f34' } },
  { id: 'butter', name: 'Mentega', bg: CREAM, invert: true, ink: FOREST, overlay: '#e8667d',
    parts: { background: '#e9dc94', hair: DEEP, body: FOREST, face: '#e8667d', clothes: '#6f8f3f', other: '#d9a400' } },
  { id: 'lettuce', name: 'Selada', bg: FOREST, invert: false, ink: CREAM, overlay: BUTTER,
    parts: { background: '#5b8a6c', hair: BUTTER, body: CREAM, face: PINK, clothes: '#c4dd8c', other: BUTTER } },
];
const CHARSETS = ['parts', 'classic', 'blocks', 'binary', 'dots', 'phrase'];
const SIGN_EMOJI = {
  Open_Palm: '✋', Thumb_Up: '👍', Thumb_Down: '👎', Closed_Fist: '✊',
  Victory: '✌', Pointing_Up: '☝', ILoveYou: '🤟', None: '·',
};
const PART_NAMES = { background: 'Latar', hair: 'Rambut', body: 'Kulit', face: 'Wajah', clothes: 'Baju', other: 'Lainnya' };
const SIGN_NAMES = {
  Open_Palm: 'telapak terbuka', Thumb_Up: 'jempol', Thumb_Down: 'jempol ke bawah', Closed_Fist: 'kepalan',
  Victory: 'peace', Pointing_Up: 'telunjuk', ILoveYou: 'i love you',
};

const state = {
  charset: 'parts', colour: 'parts', theme: 0, background: 'thin',
  edges: false, mirror: true, bones: true, cols: innerWidth < 700 ? 64 : 110, contrast: 1.3,
  phrase: 'HALO DARI SISI LAIN ', frozen: false, running: false,
};

// ---------- elements ----------
const screen = $('screen'), canvas = $('ascii'), ctx = canvas.getContext('2d');
const work = document.createElement('canvas'), wctx = work.getContext('2d', { willReadFrequently: true });
const sample = document.createElement('canvas'), sctx = sample.getContext('2d', { willReadFrequently: true });
const maskView = $('maskView'), mctx = maskView.getContext('2d');
const video = document.createElement('video');
video.muted = true; video.playsInline = true; video.setAttribute('playsinline', '');
let image = null; // still photo source
let stream = null;

let seg = null, hands = null;
let lastGrid = null; // { chars, colors, cols, rows, theme }
let lastHand = { name: 'None', score: 0, landmarks: [] };
const hold = new GestureHold(800, 0.55);
let frame = 0, ts = 0;
let segMs = 0, handMs = 0, fps = 0, fpsT = performance.now(), fpsN = 0;
let shareShown = 0;
let snapsCount = 0;
let countdownTimer = null;

// ---------- UI wiring ----------
function setChoice(groupId, value) {
  for (const b of $(groupId).querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.v === value));
  }
}
function bindChoice(groupId, key, after) {
  $(groupId).addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    state[key] = b.dataset.v; setChoice(groupId, b.dataset.v); after?.();
    redrawIfFrozen();
  });
  setChoice(groupId, state[key]);
}
function bindToggle(id, key) {
  const b = $(id);
  b.setAttribute('aria-pressed', String(state[key]));
  b.addEventListener('click', () => { state[key] = !state[key]; b.setAttribute('aria-pressed', String(state[key])); redrawIfFrozen(); });
}
bindChoice('charsetChoices', 'charset', () => { $('phraseRow').hidden = state.charset !== 'phrase'; renderParts(); });
bindChoice('colourChoices', 'colour');
bindChoice('bgChoices', 'background');
bindToggle('edgesBtn', 'edges');
bindToggle('mirrorBtn', 'mirror');
bindToggle('bonesBtn', 'bones');
$('phrase').addEventListener('input', e => { state.phrase = e.target.value || ' '; redrawIfFrozen(); });

THEMES.forEach((t, i) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'swatch'; b.title = t.name; b.setAttribute('aria-label', t.name);
  b.style.setProperty('--sw-bg', t.bg);
  b.innerHTML = `<span class="sw"><i style="background:${t.parts.face}"></i><i style="background:${t.parts.hair}"></i><i style="background:${t.parts.clothes}"></i></span><span>${t.name}</span>`;
  b.addEventListener('click', () => setTheme(i));
  $('themeChoices').append(b);
});
function setTheme(i) {
  state.theme = (i + THEMES.length) % THEMES.length;
  [...$('themeChoices').children].forEach((b, j) => b.setAttribute('aria-pressed', String(j === state.theme)));
  screen.style.setProperty('--screen-bg', THEMES[state.theme].bg);
  renderParts(); redrawIfFrozen();
}

const colsIn = $('cols'), contrastIn = $('contrast');
colsIn.value = state.cols; $('colsOut').textContent = state.cols;
colsIn.addEventListener('input', () => { state.cols = +colsIn.value; $('colsOut').textContent = state.cols; });
contrastIn.addEventListener('input', () => { state.contrast = +contrastIn.value; $('contrastOut').textContent = state.contrast.toFixed(1); redrawIfFrozen(); });

$('freeze').addEventListener('click', () => setFrozen(!state.frozen));
$('snap').addEventListener('click', () => takeSnap());
$('startCam').addEventListener('click', () => startCamera());
$('useCam').addEventListener('click', () => startCamera());
for (const id of ['fileIn', 'fileIn2']) $(id).addEventListener('change', e => { const f = e.target.files?.[0]; if (f) startFile(f); e.target.value = ''; });

// part list in "What the AI sees"
function renderParts() {
  const t = THEMES[state.theme];
  $('parts').innerHTML = CLASSES.map(c => {
    const ramp = state.charset === 'parts' ? PART_RAMPS[c].trim() : state.charset === 'phrase' ? '' : (RAMPS[state.charset] || '').trim();
    return `<li data-c="${c}"><span class="chip" style="background:${t.parts[c]}"></span>`
      + `<span class="pname">${PART_NAMES[c]}</span><code>${escapeHtml(ramp)}</code>`
      + `<span class="bar"><i style="background:${t.parts[c]}"></i></span><b class="pct">0%</b></li>`;
  }).join('');
}
function renderSigns() {
  $('signs').innerHTML = Object.entries(GESTURES).map(([g, what]) =>
    `<li data-g="${g}"><span class="star"><svg aria-hidden="true"><use href="#burst8"/></svg><span class="e">${SIGN_EMOJI[g]}</span></span><span class="what">${what}</span></li>`).join('');
}
function escapeHtml(s) { return s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]); }

// ---------- models ----------
let loadingModels = null;
function showLoading(what, p) {
  $('loading').hidden = false;
  $('loadingWhat').textContent = what;
  $('loadingBar').style.width = `${Math.round(p * 100)}%`;
  $('loadingNum').textContent = `${Math.round(p * 100)}%`;
}
async function ensureModels() {
  if (seg || noAI) return;
  if (!hasWebGL()) { turnAIOff(new Error('no WebGL2')); return; }
  if (!loadingModels) {
    loadingModels = (async () => {
      $('intro').hidden = true;
      showLoading('Membangunkan model bagian tubuh', 0);
      const s = await createSegmenter(p => showLoading('Mengunduh model bagian tubuh (16 MB)', p));
      seg = s.task;
      $('segLine').textContent = `pemisah tubuh multikelas · ${s.delegate}`;
      showLoading('Mengunduh pengenal isyarat tangan (8 MB)', 0);
      if (new URLSearchParams(location.search).get('hands') !== '0') try {
        const h = await createHands(p => showLoading('Mengunduh pengenal isyarat tangan (8 MB)', p));
        hands = h.task;
        $('handLine').textContent = `pengenal isyarat · ${h.delegate}`;
      } catch (e) {
        console.error(e);
        $('handLine').textContent = 'pengenal gagal dimuat, isyarat dimatikan';
      }
      $('loading').hidden = true;
    })().catch(e => {
      loadingModels = null;
      showError(`Model gagal dimuat: ${e.message || e}. Cek koneksi lalu coba lagi.`);
      throw e;
    });
  }
  return loadingModels;
}

function showError(msg) {
  $('loading').hidden = true;
  $('intro').hidden = false;
  $('intro').querySelector('.intro-small').textContent = msg;
}

// ---------- sources ----------
function stopSources() {
  stream?.getTracks().forEach(t => t.stop()); stream = null;
  if (video.src) { URL.revokeObjectURL(video.src); video.removeAttribute('src'); }
  video.srcObject = null; image = null;
}
async function startCamera() {
  try {
    const s = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false,
    });
    stopSources();
    stream = s; video.srcObject = s; await video.play();
    setMirror(true);
    await ensureModels();
    begin('LANGSUNG');
  } catch (e) {
    console.error(e);
    if (e?.name === 'NotAllowedError') showError('Kamera diblokir. Izinkan lewat bilah alamat, atau pakai foto atau video saja.');
    else if (e?.name === 'NotFoundError') showError('Tidak ada kamera di sini. Coba pakai foto atau video.');
    else if (!seg) { /* message already shown */ } else showError(`Kamera bermasalah: ${e.message || e}`);
  }
}
async function startFile(file) {
  stopSources();
  const url = URL.createObjectURL(file);
  try {
    if (file.type.startsWith('video/')) {
      video.src = url; video.loop = true; await video.play();
    } else {
      image = new Image(); image.src = url; await image.decode();
    }
    setMirror(false);
    await ensureModels();
    begin(file.type.startsWith('video/') ? 'VIDEO' : 'FOTO');
  } catch (e) { console.error(e); if (seg) showError(`File itu gagal dibuka: ${e.message || e}`); }
}
function setMirror(on) { state.mirror = on; $('mirrorBtn').setAttribute('aria-pressed', String(on)); }
function srcSize() {
  if (image) return [image.naturalWidth, image.naturalHeight];
  return [video.videoWidth || 640, video.videoHeight || 480];
}
function begin(tag) {
  $('intro').hidden = true;
  $('liveTag').textContent = tag; $('liveTag').classList.add('on');
  $('snap').disabled = false; $('freeze').disabled = false;
  setFrozen(false);
  if (!state.running) { state.running = true; requestAnimationFrame(loop); }
}
function setFrozen(on) {
  state.frozen = on;
  $('freeze').setAttribute('aria-pressed', String(on));
  $('freezeText').textContent = on ? 'beku' : 'bekukan';
}

// ---------- main loop ----------
let loopErr = 0, stage = '';
let noAI = ''; // set when the browser can't run the models; we then draw plain ASCII
function loop(now) {
  requestAnimationFrame(loop);
  if (state.frozen || (!seg && !noAI)) return;
  try { step(now); } catch (e) {
    if (loopErr++ < 3) console.error(e);
    $('perf').textContent = `masalah di ${stage}: ${String(e.message || e).slice(0, 80)}`;
  }
}
function turnAIOff(e) {
  console.error(e);
  noAI = 'Browser ini tidak bisa menjalankan model AI (butuh WebGL). Yang tampil ASCII biasa.';
  $('segLine').textContent = noAI;
  $('handLine').textContent = 'isyarat tangan mati di browser ini';
  lastHand = { name: 'None', score: 0, landmarks: [] };
}
function hasWebGL() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}
function step(now) {
  if (!image && video.readyState < 2) return;
  frame++;
  ts = Math.max(ts + 1, Math.round(now));

  // 1. draw the source into a small working canvas (mirrored if asked)
  const [sw, sh] = srcSize();
  const ww = 320, wh = Math.max(2, Math.round(ww * sh / sw));
  if (work.width !== ww || work.height !== wh) { work.width = ww; work.height = wh; }
  wctx.save();
  if (state.mirror) { wctx.translate(ww, 0); wctx.scale(-1, 1); }
  wctx.drawImage(image || video, 0, 0, ww, wh);
  wctx.restore();

  // 2. AI: body parts every frame, hands every other frame
  let t0 = performance.now();
  stage = 'pemisah tubuh';
  let mask = null;
  if (!noAI) {
    try { mask = segment(seg, work, ts); }
    catch (e) { turnAIOff(e); }
  }
  stage = 'menggambar';
  segMs = segMs * 0.85 + (performance.now() - t0) * 0.15;
  if (hands && !noAI && frame % 2 === 0) {
    t0 = performance.now();
    try { lastHand = recognize(hands, work, ts); } catch (e) { console.warn(e); }
    handMs = handMs * 0.85 + (performance.now() - t0) * 0.15;
  }

  // 3. sample colours at grid resolution
  const { cols, rows } = gridSize(state.cols, ww, wh, cellAspect());
  if (sample.width !== cols || sample.height !== rows) { sample.width = cols; sample.height = rows; }
  sctx.drawImage(work, 0, 0, cols, rows);
  const px = sctx.getImageData(0, 0, cols, rows).data;
  const rgb = new Uint8Array(cols * rows * 3);
  const cls = new Uint8Array(cols * rows);
  for (let y = 0, i = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++, i++) {
      rgb[i * 3] = px[i * 4]; rgb[i * 3 + 1] = px[i * 4 + 1]; rgb[i * 3 + 2] = px[i * 4 + 2];
      if (mask) {
        const mx = Math.min(mask.width - 1, Math.floor((x + 0.5) / cols * mask.width));
        const my = Math.min(mask.height - 1, Math.floor((y + 0.5) / rows * mask.height));
        cls[i] = mask.data[my * mask.width + mx];
      }
    }
  }

  draw(rgb, mask ? cls : null, cols, rows);
  updateSide(mask ? cls : null, cols, rows, now);
}

function draw(rgb, cls, cols, rows) {
  const theme = THEMES[state.theme];
  const ramp = RAMPS[state.charset] || RAMPS.classic;
  let mode = state.charset === 'parts' || state.charset === 'phrase' ? state.charset : 'ramp';
  if (!cls && mode === 'parts') mode = 'ramp';
  const { chars } = buildGrid({
    rgb, cls, cols, rows, mode, ramp, invert: theme.invert,
    toneOpts: { contrast: state.contrast }, background: state.background,
    edges: state.edges, phrase: state.phrase.toUpperCase(),
  });
  const colors = new Array(cols * rows);
  for (let i = 0; i < cols * rows; i++) {
    if (state.colour === 'ink') colors[i] = theme.ink;
    else if (state.colour === 'camera') colors[i] = cameraColour(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], theme.invert);
    else colors[i] = (cls && theme.parts[CLASSES[cls[i]]]) || theme.ink;
  }
  // hand skeleton drawn with characters (Bresenham lines between landmarks)
  if (state.bones && lastHand.landmarks?.length) {
    for (const hand of lastHand.landmarks) {
      const cell = p => [Math.round(p.x * (cols - 1)), Math.round(p.y * (rows - 1))];
      for (const [a, b] of HAND_BONES) {
        const [x0, y0] = cell(hand[a]), [x1, y1] = cell(hand[b]);
        for (const [x, y] of line(x0, y0, x1, y1)) {
          if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
          const i = y * cols + x; chars[i] = '#'; colors[i] = theme.overlay;
        }
      }
      for (const t of [...FINGER_TIPS, 0]) {
        const [x, y] = cell(hand[t]);
        if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        const i = y * cols + x; chars[i] = '@'; colors[i] = theme.overlay;
      }
    }
  }
  lastGrid = { chars, colors, cols, rows, theme, rgb, cls };
  paint(ctx, canvas, lastGrid, screen.clientWidth);
}

function cameraColour(r, g, b, invert) {
  // lift dark pixels so they still read on the screen colour
  const k = invert ? 0.85 : 1.25;
  const f = v => Math.min(255, Math.round(invert ? v * k : 40 + v * k));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

let cellW = 0.6;
function cellAspect() { return cellW; }
const FONT = '"JetBrains Mono", ui-monospace, monospace';

// Paints a grid onto a canvas `cssWidth` wide. Same code makes the snapshot PNG.
function paint(c, cv, g, cssWidth, dpr = Math.min(2, devicePixelRatio || 1)) {
  const lineH = 1.0;
  let fontPx = cssWidth / (g.cols * cellW);
  const w = Math.round(cssWidth * dpr);
  const h = Math.round(g.rows * fontPx * lineH * dpr);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = g.theme.bg; c.fillRect(0, 0, w, h);
  const fs = fontPx * dpr;
  c.font = `800 ${fs}px ${FONT}`;
  c.textBaseline = 'top';
  // group cells by colour so fillStyle changes stay few
  const byColour = new Map();
  for (let i = 0; i < g.chars.length; i++) {
    const ch = g.chars[i]; if (ch === ' ') continue;
    let arr = byColour.get(g.colors[i]); if (!arr) byColour.set(g.colors[i], arr = []);
    arr.push(i);
  }
  const cw = w / g.cols, chh = fs * lineH;
  for (const [col, arr] of byColour) {
    c.fillStyle = col;
    for (const i of arr) c.fillText(g.chars[i], (i % g.cols) * cw, ((i / g.cols) | 0) * chh);
  }
}

function redrawIfFrozen() { if (state.frozen && lastGrid) draw(lastGrid.rgb, lastGrid.cls, lastGrid.cols, lastGrid.rows); }

// ---------- side panels ----------
function updateSide(cls, cols, rows, now) {
  // fps
  fpsN++;
  if (now - fpsT > 500) { fps = fpsN * 1000 / (now - fpsT); fpsN = 0; fpsT = now; }

  // gesture hold + actions
  const h = hold.update(lastHand.name, lastHand.score, now);
  $('holdBar').style.width = `${Math.round(h.progress * 100)}%`;
  if (h.fire) onSign(h.fire);

  if (now - shareShown < 160) return; // panels update ~6 times a second
  shareShown = now;
  $('perf').textContent = `${fps.toFixed(0)} fps · ${segMs.toFixed(0)}+${handMs.toFixed(0)} ms`;

  const theme = THEMES[state.theme];
  if (!cls) { $('perf').textContent = `${fps.toFixed(0)} fps · ASCII biasa`; return; }
  const share = classShare(cls);
  for (const li of $('parts').children) {
    const k = CLASSES.indexOf(li.dataset.c), p = share[k] || 0;
    li.querySelector('.bar i').style.width = `${(p * 100).toFixed(1)}%`;
    li.querySelector('.pct').textContent = `${Math.round(p * 100)}%`;
    li.classList.toggle('seen', p > 0.01);
  }
  // mask preview, one pixel per cell
  if (maskView.width !== cols || maskView.height !== rows) { maskView.width = cols; maskView.height = rows; }
  const img = mctx.createImageData(cols, rows);
  const rgbOf = hex => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  const lut = CLASSES.map(c => rgbOf(theme.parts[c]));
  const bg = rgbOf(theme.bg);
  for (let i = 0; i < cls.length; i++) {
    const v = cls[i] === 0 ? bg : lut[cls[i]] || bg;
    img.data[i * 4] = v[0]; img.data[i * 4 + 1] = v[1]; img.data[i * 4 + 2] = v[2]; img.data[i * 4 + 3] = 255;
  }
  mctx.putImageData(img, 0, 0);

  // current sign
  const name = lastHand.name, has = name && name !== 'None';
  $('signEmoji').textContent = SIGN_EMOJI[has ? name : 'None'] || '·';
  $('signName').textContent = has ? (SIGN_NAMES[name] || name.replace('_', ' ')) : (lastHand.landmarks?.length ? 'ada tangan, belum ada isyarat' : 'belum ada tangan');
  $('signScore').textContent = has ? `${Math.round(lastHand.score * 100)}% yakin · ${GESTURES[name] || ''}` : 'angkat isyarat ke kamera';
  for (const li of $('signs').children) li.classList.toggle('on', li.dataset.g === name);
}

function onSign(name) {
  switch (name) {
    case 'Open_Palm': {
      const i = (CHARSETS.indexOf(state.charset) + 1) % CHARSETS.length;
      state.charset = CHARSETS[i]; setChoice('charsetChoices', state.charset);
      $('phraseRow').hidden = state.charset !== 'phrase'; renderParts();
      break;
    }
    case 'Thumb_Up': setTheme(state.theme + 1); break;
    case 'Thumb_Down': setTheme(state.theme - 1); break;
    case 'Closed_Fist': setFrozen(!state.frozen); break;
    case 'Pointing_Up': state.edges = !state.edges; $('edgesBtn').setAttribute('aria-pressed', String(state.edges)); break;
    case 'ILoveYou': {
      state.background = state.background === 'off' ? 'thin' : 'off'; setChoice('bgChoices', state.background);
      break;
    }
    case 'Victory': countdownSnap(); break;
  }
  pop($('signs').querySelector(`[data-g="${name}"]`));
}
function pop(el) { if (!el) return; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }

// ---------- snapshots ----------
function countdownSnap() {
  if (countdownTimer) return;
  const el = $('countdown'); let n = 3;
  el.hidden = false; el.textContent = n;
  countdownTimer = setInterval(() => {
    n--;
    if (n > 0) { el.textContent = n; return; }
    clearInterval(countdownTimer); countdownTimer = null; el.hidden = true;
    takeSnap();
  }, 800);
}

function takeSnap() {
  if (!lastGrid) return;
  const g = lastGrid;
  const out = document.createElement('canvas');
  const c = out.getContext('2d');
  // poster: ascii picture on a thick coloured mat with a printed caption
  const pic = document.createElement('canvas');
  paint(pic.getContext('2d'), pic, g, Math.max(900, g.cols * 9), 1);
  const pad = 40, cap = 84;
  out.width = pic.width + pad * 2; out.height = pic.height + pad * 2 + cap;
  c.fillStyle = PINK; c.fillRect(0, 0, out.width, out.height);
  c.fillStyle = CREAM; c.fillRect(pad - 12, pad - 12, pic.width + 24, pic.height + 24);
    c.drawImage(pic, pad, pad);
  const capY = out.height - cap / 2 - 4;
  c.textBaseline = 'middle';
  c.font = `46px "Luckiest Guy", sans-serif`;
  c.lineJoin = 'round';
  // block extrusion down-right, then outline, then fill: the cafe wordmark look
  c.fillStyle = FOREST;
  for (let k = 5; k >= 1; k--) c.fillText('CERMIN ASCII', pad + k, capY + k);
  c.strokeStyle = FOREST; c.lineWidth = 6; c.strokeText('CERMIN ASCII', pad, capY);
  c.fillStyle = CREAM; c.fillText('CERMIN ASCII', pad, capY);
  c.font = `600 18px "Onest", sans-serif`; c.textAlign = 'right'; c.fillStyle = FOREST;
  const d = new Date();
  c.fillText(`no.${String(++snapsCount).padStart(2, '0')} · ${d.toLocaleDateString('id-ID')} · ${g.cols}x${g.rows}`, out.width - pad, capY);

  const text = toText(g.chars, g.cols, g.rows);
  out.toBlob(blob => addSnap(blob, text, snapsCount), 'image/png');
  const f = $('flash'); f.hidden = false; f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
  setTimeout(() => { f.hidden = true; }, 450);
}

function addSnap(blob, text, n) {
  $('snapsEmpty').hidden = true;
  const png = URL.createObjectURL(blob);
  const txt = URL.createObjectURL(new Blob([text + '\n'], { type: 'text/plain' }));
  const li = document.createElement('li');
  li.style.setProperty('--tilt', `${(n % 2 ? -1 : 1) * (1 + (n % 3))}deg`);
  li.innerHTML = `<img src="${png}" alt="Jepretan ${n}"><div class="snap-acts">`
    + `<a class="dl" href="${png}" download="ascii-mirror-${n}.png">PNG</a>`
    + `<a class="dl" href="${txt}" download="ascii-mirror-${n}.txt">TXT</a></div>`;
  $('strip').prepend(li);
}

// ---------- start ----------
async function init() {
  try { await document.fonts.load(`800 20px ${FONT}`); await document.fonts.load('20px "Luckiest Guy"'); await document.fonts.load('600 18px "Onest"'); } catch { /* fonts are optional */ }
  ctx.font = `800 100px ${FONT}`;
  cellW = ctx.measureText('M').width / 100 || 0.6;
  renderParts(); renderSigns(); setTheme(0);
  // empty screen pattern so the frame is not blank before the camera starts
  const cols = state.cols, rows = Math.round(cols * 0.75 * cellW);
  const rgb = new Uint8Array(cols * rows * 3);
  for (let i = 0; i < cols * rows; i++) {
    const x = i % cols, y = (i / cols) | 0;
    const v = (Math.sin(x * 0.18) + Math.cos(y * 0.35) + 2) * 50;
    rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = v;
  }
  const g = buildGrid({ rgb, cls: null, cols, rows, mode: 'ramp', ramp: ' .·:', toneOpts: {} });
  paint(ctx, canvas, { chars: g.chars, colors: new Array(cols * rows).fill(FOREST), cols, rows, theme: THEMES[0] }, screen.clientWidth);
  addEventListener('resize', () => { if (lastGrid && state.frozen) redrawIfFrozen(); });
}
init();
