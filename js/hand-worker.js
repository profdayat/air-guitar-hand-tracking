// Deteksi tangan di thread terpisah supaya animasi dan suara tidak pernah tersendat.
import { FilesetResolver, HandLandmarker } from '../vendor/vision_bundle.mjs';

let lm, lastTs = 0;

async function make(delegate) {
  const files = await FilesetResolver.forVisionTasks(new URL('../vendor/wasm', import.meta.url).href, true);
  const h = await HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: new URL('../models/hand_landmarker.task', import.meta.url).href, delegate },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.4,
    minTrackingConfidence: 0.4, // rendah supaya jari yang blur saat memetik tidak hilang
  });
  h.detectForVideo(new ImageData(640, 360), ++lastTs); // pemanasan
  return h;
}

onmessage = async ({ data }) => {
  if (data.type === 'init') {
    let delegate = data.delegate;
    try { lm = await make(delegate); }
    catch (e) {
      if (delegate === 'CPU') { postMessage({ type: 'error', message: String(e?.message ?? e) }); return; }
      try { delegate = 'CPU'; lm = await make(delegate); }
      catch (e2) { postMessage({ type: 'error', message: String(e2?.message ?? e2) }); return; }
    }
    postMessage({ type: 'ready', delegate });
    return;
  }
  const t0 = performance.now();
  let hands = [];
  try {
    lastTs = Math.max(lastTs + 1, data.t);
    hands = lm.detectForVideo(data.frame, lastTs).landmarks.map((h) => h.map(({ x, y }) => ({ x, y })));
  } catch (e) { console.error('deteksi gagal', e); }
  data.frame.close();
  postMessage({ type: 'hands', hands, t: data.t, ms: performance.now() - t0 });
};
