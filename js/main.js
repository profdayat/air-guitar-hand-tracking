import { StringEngine, midiToName } from './engine.js';
import { Guitar } from './audio.js';
import { Renderer, colorOf } from './render.js';

const $ = (id) => document.getElementById(id);
const video = $('cam'), stage = $('stage'), logEl = $('log');
const engine = new StringEngine(), guitar = new Guitar(), view = new Renderer($('view'));
const params = new URLSearchParams(location.search);
const stats = { fps: 0, detectMs: 0, audioMs: 0, camFps: 0, plucks: 0, strings: 0, delegate: '' };
window.comvis = { stats, engine, guitar }; // untuk pengecekan dari konsol

let worker, busy = false, waiting = false, aspect = 16 / 9, running = false;

function log(left, right, color = '') {
  const row = document.createElement('div');
  const l = document.createElement('span'), r = document.createElement('span');
  l.textContent = `> ${left}`; r.textContent = `→ ${right}`;
  row.style.color = color;
  row.append(l, r);
  logEl.append(row);
  while (logEl.children.length > 5) logEl.firstChild.remove();
}

function handle(ev) {
  for (const e of ev) {
    if (e.type === 'pluck') {
      guitar.pluck(e.s.id, e.s.midi, e.vel, e.pos, e.at.x);
      view.burst(e.at, e.s, e.vel);
      stats.plucks++;
      log(`flick ${Math.round(e.speed * video.videoWidth)} px/s`, `play ${midiToName(e.s.midi)}`, colorOf(e.s));
    } else if (e.type === 'create') { log('both hands pinch', 'new string', '#fff'); }
    else if (e.type === 'letgo') log('let go', `string ${midiToName(e.s.midi)}`, colorOf(e.s));
    else if (e.type === 'remove') { guitar.mute(e.s.id); log('string removed', midiToName(e.s.midi), '#999'); }
    else if (e.type === 'pinch') log(`fingers touch, gap ${e.gap.toFixed(2)}`, 'pinch', '#6ff');
    else if (e.type === 'hand') log('hand found', '21 points', '#9f9');
    else if (e.type === 'lost') log('hand left the frame', 'released', '#999');
  }
}

async function sendFrame() {
  if (busy) { waiting = true; return; } // selalu ambil frame terbaru, jangan mengantre
  busy = true; waiting = false;
  const t = performance.now();
  try {
    const frame = await createImageBitmap(video);
    worker.postMessage({ type: 'frame', frame, t }, [frame]);
  } catch { busy = false; }
}

let camCount = 0;
function onVideoFrame() { camCount++; sendFrame(); video.requestVideoFrameCallback(onVideoFrame); }

function onWorker({ data }) {
  if (data.type !== 'hands') return;
  busy = false;
  stats.detectMs += 0.1 * (data.ms - stats.detectMs);
  // Dicerminkan supaya terasa seperti bercermin.
  handle(engine.update(data.hands.map((h) => h.map((p) => ({ x: 1 - p.x, y: p.y / aspect }))), data.t));
  if (waiting) sendFrame();
}

function startWorker() {
  return new Promise((ok, fail) => {
    worker = new Worker(new URL('./hand-worker.js', import.meta.url), { type: 'module' });
    worker.onerror = (e) => fail(new Error(e.message || 'the hand tracker could not load'));
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') { stats.delegate = data.delegate; worker.onmessage = onWorker; ok(); }
      else if (data.type === 'error') fail(new Error(data.message));
    };
    worker.postMessage({ type: 'init', delegate: params.get('delegate')?.toUpperCase() === 'CPU' ? 'CPU' : 'GPU' });
  });
}

async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 60 }, facingMode: 'user' },
  });
  video.srcObject = stream;
  await video.play();
  fitStage();
}

// Ukuran video berubah saat HP diputar.
function fitStage() {
  if (!video.videoWidth) return;
  aspect = video.videoWidth / video.videoHeight;
  stage.style.setProperty('--aspect', aspect);
}
video.addEventListener('resize', fitStage);

let last = performance.now(), frames = 0, tick = last;
function loop(now) {
  view.resize(aspect);
  view.draw(engine, performance.now(), Math.min(0.05, (now - last) / 1000));
  last = now; frames++;
  if (now - tick > 500) {
    const k = 1000 / (now - tick);
    stats.fps = Math.round(frames * k); stats.camFps = Math.round(camCount * k);
    stats.audioMs = guitar.latencyMs; stats.strings = engine.strings.length;
    frames = camCount = 0; tick = now;
    $('perf').textContent = `camera ${stats.camFps} fps · tracking ${stats.detectMs.toFixed(0)} ms (${stats.delegate}) · audio ${stats.audioMs.toFixed(0)} ms`;
    $('count').textContent = `hands ${engine.hands.length} · points ${engine.hands.length * 21} · strings ${stats.strings}`;
  }
  requestAnimationFrame(loop);
}

const explain = (e) => ({
  NotAllowedError: 'Camera permission was denied. Click the camera icon in the address bar, allow access, then try again.',
  NotFoundError: 'No camera found. Check that your webcam is connected.',
  NotReadableError: 'Another app is using the camera. Close it, then try again.',
}[e.name] ?? `Could not start: ${e.message}`);

$('start').onclick = async () => {
  $('start').disabled = true;
  $('status').textContent = 'Preparing camera, hand tracking, and sound…';
  try {
    await Promise.all([guitar.ctx ? 0 : guitar.start(), stats.delegate ? 0 : startWorker(), startCamera()]);
    $('intro').hidden = true;
    if (!running) { running = true; onVideoFrame(); requestAnimationFrame(loop); }
    guitar.pluck(-1, 52, 0.5); // tanda suara siap
  } catch (e) {
    console.error(e);
    $('status').textContent = explain(e);
    $('start').disabled = false;
  }
};

$('scale').onchange = (e) => { engine.setScale(e.target.value); e.target.blur(); };
const clear = () => { engine.clear(); if (guitar.node) guitar.mute(); };
const undo = () => { const s = engine.undo(); if (s) guitar.mute(s.id); };
$('clear').onclick = clear;
$('undo').onclick = undo;
addEventListener('keydown', (e) => {
  if (e.key === 'c') clear();
  if (e.key === 'z') undo();
});
