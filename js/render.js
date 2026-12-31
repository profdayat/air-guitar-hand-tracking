import { midiToName } from './engine.js';

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const HUES = [265, 48, 320, 190, 140, 20];
export const colorOf = (s, l = 72) => `hsl(${HUES[s.id % HUES.length]} 95% ${l}%)`;

export class Renderer {
  constructor(canvas) {
    this.cv = canvas;
    this.sparks = [];
    // Jangan pakai desynchronized: di Android kanvasnya bisa jadi hitam dan menutupi video.
    this.g = canvas.getContext('2d');
  }

  resize(aspect) {
    const r = this.cv.getBoundingClientRect(), d = Math.min(devicePixelRatio, 1.5);
    const w = Math.min(1280, Math.round(r.width * d));
    if (w && (this.cv.width !== w || this.aspect !== aspect)) { this.cv.width = w; this.cv.height = Math.round(w / aspect); this.aspect = aspect; }
  }

  burst(at, s, vel) {
    for (let i = 0; i < 10 + 22 * vel; i++) {
      const a = Math.random() * 6.283, v = (0.05 + Math.random() * 0.35) * vel;
      this.sparks.push({ x: at.x, y: at.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.08, life: 1, c: colorOf(s, 82) });
    }
    if (this.sparks.length > 220) this.sparks.splice(0, this.sparks.length - 220);
  }

  draw(video, mirror, engine, now, dt) {
    const { g, cv } = this, W = cv.width, u = Math.max(W / 1280, 0.8);
    // Video digambar di kanvas yang sama, supaya tidak bergantung pada penumpukan lapisan di HP.
    g.save();
    if (mirror) { g.translate(W, 0); g.scale(-1, 1); }
    g.drawImage(video, 0, 0, W, cv.height);
    g.restore();
    g.lineCap = 'round';
    for (const h of engine.hands) this.#hand(h, W, u);
    g.globalCompositeOperation = 'lighter';
    for (const s of engine.strings) this.#string(s, now, W, u);
    for (const p of this.sparks) {
      p.life -= dt * 1.6; p.vy += 0.5 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.life <= 0) continue;
      g.globalAlpha = p.life; g.fillStyle = p.c;
      g.fillRect(p.x * W, p.y * W, 3 * u, 3 * u);
    }
    this.sparks = this.sparks.filter((p) => p.life > 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.font = `700 ${20 * u}px ui-monospace, monospace`;
    g.textAlign = 'center'; g.lineWidth = 4 * u; g.strokeStyle = '#000a'; g.fillStyle = '#fff';
    for (const s of engine.strings) {
      const x = ((s.a.x + s.b.x) / 2) * W, y = ((s.a.y + s.b.y) / 2) * W - 16 * u, n = midiToName(s.midi);
      g.strokeText(n, x, y); g.fillText(n, x, y);
    }
  }

  #hand(h, W, u) {
    const g = this.g;
    g.strokeStyle = '#ff3024'; g.lineWidth = 2.5 * u;
    g.beginPath();
    for (const [i, j] of BONES) { g.moveTo(h.pts[i].x * W, h.pts[i].y * W); g.lineTo(h.pts[j].x * W, h.pts[j].y * W); }
    g.stroke();
    g.fillStyle = '#6dff3b';
    g.beginPath();
    for (const p of h.pts) { g.moveTo(p.x * W + 4.5 * u, p.y * W); g.arc(p.x * W, p.y * W, 4.5 * u, 0, 6.283); }
    g.fill();
    if (h.pinched) { g.strokeStyle = '#fff'; g.lineWidth = 2 * u; g.beginPath(); g.arc(h.pinchPt.x * W, h.pinchPt.y * W, 13 * u, 0, 6.283); g.stroke(); }
  }

  #string(s, now, W, u) {
    const g = this.g, ax = s.a.x * W, ay = s.a.y * W, bx = s.b.x * W, by = s.b.y * W;
    const L = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / L, ny = (bx - ax) / L;
    const age = Math.max(0, now - s.hit) / 1000, e = s.vel * Math.exp(-age * 2.6), amp = Math.min(26 * u, L * 0.09) * e;
    const path = (phase) => {
      g.beginPath(); g.moveTo(ax, ay);
      const N = e > 0.01 ? 28 : 1;
      for (let i = 1; i <= N; i++) {
        const t = i / N, w = N === 1 ? 0 : amp * (Math.sin(Math.PI * t) * Math.cos(age * 95 + phase) + 0.45 * Math.sin(2 * Math.PI * t) * Math.cos(age * 171 + phase) + 0.25 * Math.sin(3 * Math.PI * t) * Math.cos(age * 260));
        g.lineTo(ax + (bx - ax) * t + nx * w, ay + (by - ay) * t + ny * w);
      }
      g.stroke();
    };
    // Cahaya dibuat dari garis tebal transparan; jauh lebih ringan daripada shadowBlur.
    g.strokeStyle = colorOf(s, 60);
    for (const [w, a] of [[16, 0.1 + 0.15 * e], [8, 0.2 + 0.2 * e]]) { g.globalAlpha = a; g.lineWidth = w * u; path(0); }
    if (e > 0.05) { g.globalAlpha = 0.35; g.lineWidth = 1.2 * u; path(1.4); path(2.8); }
    g.globalAlpha = 1; g.strokeStyle = colorOf(s, 88); g.lineWidth = 3 * u; path(0);
    g.fillStyle = '#fff';
    for (const [x, y] of [[ax, ay], [bx, by]]) { g.beginPath(); g.arc(x, y, 5 * u, 0, 6.283); g.fill(); }
  }
}
