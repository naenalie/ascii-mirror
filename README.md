# ASCII mirror (Cermin ASCII)

Your webcam, typed out live in letters. Two small AI models run in the browser and decide which letters go where.

**Try it:** https://naenalie.github.io/ascii-mirror/

![Cermin ASCII, a photo of a peace sign drawn in letters](docs/screenshot.png)

The site itself is in Bahasa Indonesia. Its look follows a matcha cafe branding sheet: flat pink, cream and greens, grid-paper posters, starbursts and hand-cut lettering.

## What it does

- Turns the camera (or a photo or video you pick) into coloured ASCII art, about 30 times a second.
- A **body-part segmenter** labels every pixel as room, hair, skin, face, clothes or other. Each part gets its own set of characters and its own colour, so your face is drawn with `.:-=+*#%@` while your hoodie is drawn with `░▒▓█`.
- A **hand-sign recognizer** watches for seven signs. Hold one still for under a second to use it:

  | Sign | Action |
  | --- | --- |
  | ✋ open palm | next character set |
  | 👍 / 👎 | next / previous colour theme |
  | ✊ fist | freeze the frame |
  | ✌ victory | 3-2-1 countdown, then a snapshot |
  | ☝ pointing up | edge lines on / off |
  | 🤟 I love you | background on / off |

- The side panel shows what the AI sees: the live mask, how much of the frame each part takes up, the sign it reads and how sure it is.
- Snapshots save as a poster PNG and as a plain `.txt` you can paste anywhere.

Nothing is uploaded. The models download once from Google's model storage, then every frame is read on your own device.

## How it works

```
camera frame ──► 320 px working canvas ──► segmenter ──► class per cell ─┐
       │                                                                 ├──► character grid ──► canvas text
       └──────► sample at grid size (cols × rows) ──► luma, tone, edges ─┘
                                   gesture recognizer ──► 21 hand points ──► bones drawn in '#'
```

**AI part (Kecerdasan Buatan)**

- `selfie_multiclass_256x256` from MediaPipe: a small CNN that outputs one of six classes per pixel. The category mask is sampled at the centre of each character cell.
- `gesture_recognizer` from MediaPipe: hand landmark detection (21 points per hand) plus a gesture classifier. A sign only fires after it is held for 800 ms with at least 55 % confidence (`GestureHold` in `js/ascii-core.js`), so a passing hand doesn't trigger anything.
- Both run with MediaPipe Tasks Vision (WebAssembly, GPU delegate with a CPU fallback). If a browser can't run them, the page falls back to plain ASCII.

**Graphics part (Grafika Komputer)**

- Grid sizing with aspect correction: monospace cells are taller than wide, so rows are scaled by the measured glyph ratio.
- Rec. 709 luma, then contrast, brightness and gamma.
- Brightness mapped onto character ramps (dark to dense).
- Sobel operator for edges; the gradient direction picks `|`, `/`, `-` or `\`.
- Bresenham's line algorithm draws the hand skeleton between landmarks, one character cell at a time.
- Rendering groups cells by colour so each colour is one batch of `fillText` calls.

## Run it locally

It's plain HTML, CSS and ES modules, no build step.

```bash
git clone https://github.com/naenalie/ascii-mirror.git
cd ascii-mirror
python3 -m http.server 8000   # then open http://localhost:8000
```

The camera needs `localhost` or HTTPS.

Tests for the pure ASCII logic (no browser needed):

```bash
node --test tests/*.test.mjs
```

## Files

- `js/ascii-core.js`: grid maths, ramps, tone, Sobel, Bresenham, gesture hold. No DOM, fully tested.
- `js/ai.js`: loads the two MediaPipe models with download progress.
- `js/app.js`: camera, main loop, drawing, side panel, snapshots.

## Credits

Models and runtime by [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/guide) (Apache 2.0). Code by naenalie, MIT licence.
