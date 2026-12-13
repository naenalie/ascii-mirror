// Loads the two MediaPipe models that run in the browser.
// Nothing leaves the device: the models are downloaded once, then every frame is read locally.

const VERSION = '1.4.0';
const CDNS = [
  `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`,
  `https://unpkg.com/@mediapipe/tasks-vision@${VERSION}`,
];
export const MODELS = {
  segmenter: {
    url: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite',
    label: 'body-part segmenter',
  },
  hands: {
    url: 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/latest/gesture_recognizer.task',
    label: 'hand-sign recognizer',
  },
};

let visionPromise = null;
export function loadVision() {
  if (!visionPromise) {
    visionPromise = (async () => {
      let lastErr;
      for (const base of CDNS) {
        try {
          const mod = await import(`${base}/vision_bundle.mjs`);
          const fileset = await mod.FilesetResolver.forVisionTasks(`${base}/wasm`);
          return { mod, fileset };
        } catch (e) { lastErr = e; }
      }
      visionPromise = null;
      throw lastErr;
    })();
  }
  return visionPromise;
}

// Downloads a model with progress so the page can show how far along it is.
export async function fetchModel(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`model download failed (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) {
    const buf = new Uint8Array(await res.arrayBuffer());
    onProgress?.(1, buf.length);
    return buf;
  }
  const reader = res.body.getReader();
  const out = new Uint8Array(total);
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out.set(value, got);
    got += value.length;
    onProgress?.(got / total, total);
  }
  return out;
}

const params = new URLSearchParams(location.search);
async function withDelegate(make) {
  if (params.get('delegate') === 'cpu') return { task: await make('CPU'), delegate: 'CPU' };
  try { return { task: await make('GPU'), delegate: 'GPU' }; }
  catch (e) {
    console.warn('GPU delegate failed, using CPU', e);
    return { task: await make('CPU'), delegate: 'CPU' };
  }
}

export async function createSegmenter(onProgress) {
  const { mod, fileset } = await loadVision();
  const buf = await fetchModel(MODELS.segmenter.url, onProgress);
  const { task, delegate } = await withDelegate(d => mod.ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: buf, delegate: d },
    runningMode: 'VIDEO',
    outputCategoryMask: true,
    outputConfidenceMasks: false,
  }));
  return { task, delegate, labels: task.getLabels?.() || [] };
}

export async function createHands(onProgress) {
  const { mod, fileset } = await loadVision();
  const buf = await fetchModel(MODELS.hands.url, onProgress);
  const { task, delegate } = await withDelegate(d => mod.GestureRecognizer.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: buf, delegate: d },
    runningMode: 'VIDEO',
    numHands: 2,
  }));
  return { task, delegate };
}

// Runs the segmenter on one frame and returns a copy of the category mask.
export function segment(seg, source, ts) {
  let out = null;
  seg.segmentForVideo(source, ts, result => {
    const m = result.categoryMask;
    if (m) out = { data: m.getAsUint8Array().slice(), width: m.width, height: m.height };
  });
  return out;
}

export function recognize(hands, source, ts) {
  const r = hands.recognizeForVideo(source, ts);
  const top = r.gestures?.[0]?.[0];
  return {
    name: top?.categoryName || 'None',
    score: top?.score || 0,
    landmarks: r.landmarks || [],
  };
}
