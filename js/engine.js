// Logika gestur: tangan (landmark) -> senar -> petikan. Tanpa DOM, jadi bisa dites di Node.
// Semua koordinat memakai satuan "lebar frame": x 0..1, y 0..(tinggi/lebar).

const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const SCALES = {
  pentatonik: [0, 3, 5, 7, 10], // E minor pentatonik, nada apa pun terdengar cocok
  minor: [0, 2, 3, 5, 7, 8, 10],
  mayor: [0, 2, 4, 5, 7, 9, 11],
  kromatik: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

export const CFG = {
  lowestMidi: 40, // E2, senar terendah gitar
  highestMidi: 88,
  longest: 0.7, // panjang senar yang menghasilkan nada terendah
  minLength: 0.07, // lebih pendek dari ini: senar dibuang saat dilepas
  maxStrings: 6,
  pinchOn: 0.27, // jarak jempol-telunjuk dibagi ukuran tangan
  pinchOff: 0.42,
  pinchMaxSpeed: 0.9, // mencubit sambil bergerak cepat dianggap memetik
  createDwellMs: 70,
  grabRadius: 0.05,
  grabDwellMs: 180, // ujung senar baru terpegang bila cubitan ditahan diam sebentar
  grabMaxSpeed: 0.3,
  grabAfterPluckMs: 500,
  pluckMinSpeed: 0.35, // lebar frame per detik
  lookaheadMs: 25, // prediksi gerakan jari untuk menutupi jeda kamera
  sameDirMs: 130, // petikan searah oleh tangan yang sama dihitung sekali
  reverseMs: 45,
  releaseGraceMs: 160,
  handLostMs: 250,
};

export const midiToFreq = (m) => 440 * 2 ** ((m - 69) / 12);
export const midiToName = (m) => NOTE_NAMES[m % 12] + (Math.floor(m / 12) - 1);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Seperti senar asli: setengah panjang = naik satu oktaf.
export function lengthToMidi(len, scale, current = null) {
  const raw = CFG.lowestMidi + 12 * Math.log2(CFG.longest / Math.max(len, 0.01));
  let best = CFG.lowestMidi;
  for (let m = CFG.lowestMidi; m <= CFG.highestMidi; m++) {
    if (!scale.includes((m - CFG.lowestMidi) % 12)) continue;
    if (Math.abs(m - raw) < Math.abs(best - raw)) best = m;
  }
  // Histeresis supaya nada tidak bolak-balik karena tangan sedikit gemetar.
  if (current !== null && Math.abs(current - raw) - Math.abs(best - raw) < 0.5) return current;
  return best;
}

// Titik potong segmen p->q dengan senar a->b; mengembalikan posisi 0..1 di senar, atau null.
export function crossing(p, q, a, b) {
  const rx = q.x - p.x, ry = q.y - p.y, sx = b.x - a.x, sy = b.y - a.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((a.x - p.x) * sy - (a.y - p.y) * sx) / den;
  const u = ((a.x - p.x) * ry - (a.y - p.y) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? u : null;
}

// One Euro filter: halus saat tangan diam, hampir tanpa jeda saat bergerak cepat.
class OneEuro {
  constructor(minCut = 1.8, beta = 25) { this.minCut = minCut; this.beta = beta; this.x = null; this.dx = 0; }
  step(v, dt) {
    if (this.x === null) return (this.x = v);
    const k = (c) => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    this.dx += k(1) * ((v - this.x) / dt - this.dx);
    this.x += k(this.minCut + this.beta * Math.abs(this.dx)) * (v - this.x);
    return this.x;
  }
}

const PLUCK_TIPS = [8, 12]; // ujung telunjuk dan jari tengah

export class StringEngine {
  constructor() {
    this.hands = [];
    this.strings = [];
    this.scale = SCALES.pentatonik;
    this.nextId = 1;
    this.bothSince = null;
    this.pluckState = new Map();
  }

  clear() { this.strings = []; for (const h of this.hands) h.hold = null; this.pluckState.clear(); }
  undo() {
    const s = this.strings.pop();
    if (s) for (const h of this.hands) if (h.hold?.s === s) h.hold = null;
    return s;
  }
  setScale(name) {
    this.scale = SCALES[name];
    for (const s of this.strings) s.midi = lengthToMidi(dist(s.a, s.b), this.scale);
  }

  // detections: array berisi 21 titik {x,y} per tangan. t dalam milidetik. Mengembalikan daftar kejadian.
  update(detections, t) {
    const ev = [];
    this.#track(detections, t, ev);
    for (const h of this.hands) if (h.seen === t) this.#pinch(h, t, ev);
    this.#create(t, ev);
    this.#moveHeld();
    for (const h of this.hands) if (h.seen === t) this.#pluck(h, t, ev);
    return ev;
  }

  #track(dets, t, ev) {
    // Pasangkan tiap deteksi dengan tangan terdekat; label kiri/kanan dari model kadang tertukar.
    const pairs = [];
    dets.forEach((d, i) => this.hands.forEach((h) => {
      const dd = dist(d[9], h.pts[9]);
      if (dd < 0.35) pairs.push([dd, i, h]);
    }));
    pairs.sort((a, b) => a[0] - b[0]);
    const usedD = new Set(), usedH = new Set();
    for (const [, i, h] of pairs) {
      if (usedD.has(i) || usedH.has(h)) continue;
      usedD.add(i); usedH.add(h);
      this.#feed(h, dets[i], t);
    }
    dets.forEach((d, i) => {
      if (usedD.has(i)) return;
      const h = { id: this.nextId++, pts: d, prev: null, seen: t, dt: 0, pinched: false, hold: null, graceUntil: 0, lastPluck: -1e9, nearSince: null, fx: new OneEuro(), fy: new OneEuro(), speed: 0 };
      this.#feed(h, d, t);
      h.prev = null;
      this.hands.push(h);
      ev.push({ type: 'hand' });
    });
    this.hands = this.hands.filter((h) => {
      if (t - h.seen <= CFG.handLostMs) return true;
      this.#release(h, t, ev);
      ev.push({ type: 'lost' });
      return false;
    });
  }

  #feed(h, d, t) {
    const dt = t - h.seen;
    h.prev = dt > 0 && dt < 120 ? h.pts : null; // jangan menyapu dari posisi lama setelah tangan hilang
    h.dt = dt; h.pts = d; h.seen = t;
    const size = Math.max(dist(d[0], d[9]), dist(d[5], d[17]) * 1.3, 1e-4);
    h.gap = dist(d[4], d[8]) / size;
    const sec = Math.max(dt, 1) / 1000;
    const mx = (d[4].x + d[8].x) / 2, my = (d[4].y + d[8].y) / 2;
    h.speed = h.prev ? Math.hypot(mx - (h.prev[4].x + h.prev[8].x) / 2, my - (h.prev[4].y + h.prev[8].y) / 2) / sec : 0;
    h.pinchPt = { x: h.fx.step(mx, sec), y: h.fy.step(my, sec) };
  }

  #pinch(h, t, ev) {
    if (!h.pinched && h.gap < CFG.pinchOn && h.speed < CFG.pinchMaxSpeed) {
      h.pinched = true;
      ev.push({ type: 'pinch', gap: h.gap });
    } else if (h.pinched && h.gap > CFG.pinchOff) {
      h.pinched = false;
      this.#release(h, t, ev);
    }
    this.#grab(h, t);
  }

  // Pegang lagi ujung senar yang sudah ada. Syarat diam mencegah tangan pemetik ikut mencengkeram senar.
  #grab(h, t) {
    let best = null;
    if (h.pinched && !h.hold && h.speed < CFG.grabMaxSpeed && t - h.lastPluck > CFG.grabAfterPluckMs) {
      for (const s of this.strings) for (const end of ['a', 'b']) {
        const d = dist(h.pinchPt, s[end]);
        const taken = this.hands.some((o) => o.hold?.s === s && o.hold.end === end);
        if (!taken && d < CFG.grabRadius && (!best || d < best.d)) best = { s, end, d };
      }
    }
    if (!best) { h.nearSince = null; return; }
    h.nearSince ??= t;
    if (t - h.nearSince >= CFG.grabDwellMs) { h.hold = { s: best.s, end: best.end }; h.nearSince = null; }
  }

  #release(h, t, ev) {
    if (!h.hold) return;
    const { s } = h.hold;
    h.hold = null;
    h.graceUntil = t + CFG.releaseGraceMs;
    if (dist(s.a, s.b) < CFG.minLength) {
      this.strings = this.strings.filter((o) => o !== s);
      for (const o of this.hands) if (o.hold?.s === s) o.hold = null;
      ev.push({ type: 'remove', s });
    } else ev.push({ type: 'letgo', s });
  }

  #create(t, ev) {
    const free = this.hands.filter((h) => h.seen === t && h.pinched && !h.hold && h.nearSince === null && h.speed < CFG.pinchMaxSpeed);
    if (free.length < 2) { this.bothSince = null; return; }
    this.bothSince ??= t;
    if (t - this.bothSince < CFG.createDwellMs) return;
    this.bothSince = null;
    const [l, r] = free.slice(0, 2).sort((p, q) => p.pinchPt.x - q.pinchPt.x);
    const s = { id: this.nextId++, a: { ...l.pinchPt }, b: { ...r.pinchPt }, midi: null, hue: 0, hit: -1e9, vel: 0, pos: 0.5 };
    s.midi = lengthToMidi(dist(s.a, s.b), this.scale);
    l.hold = { s, end: 'a' };
    r.hold = { s, end: 'b' };
    this.strings.push(s);
    ev.push({ type: 'create', s });
    if (this.strings.length > CFG.maxStrings) ev.push({ type: 'remove', s: this.strings.shift() });
  }

  #moveHeld() {
    for (const h of this.hands) {
      if (!h.hold) continue;
      const { s, end } = h.hold;
      s[end] = { ...h.pinchPt };
      s.midi = lengthToMidi(dist(s.a, s.b), this.scale, s.midi);
    }
  }

  #pluck(h, t, ev) {
    if (!h.prev || h.hold || t < h.graceUntil) return;
    for (const tip of PLUCK_TIPS) {
      const p = h.prev[tip], q = h.pts[tip];
      const speed = dist(p, q) / (h.dt / 1000);
      if (speed < CFG.pluckMinSpeed) continue;
      // Perpanjang lintasan sedikit ke depan supaya bunyi keluar tepat saat jari terlihat menyentuh senar.
      const k = 1 + CFG.lookaheadMs / h.dt;
      const ahead = { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
      for (const s of this.strings) {
        if (dist(s.a, s.b) < CFG.minLength) continue;
        const pos = crossing(p, ahead, s.a, s.b);
        if (pos === null) continue;
        const dir = Math.sign((s.b.x - s.a.x) * (p.y - s.a.y) - (s.b.y - s.a.y) * (p.x - s.a.x)) || 1;
        const key = `${s.id}:${h.id}`;
        const last = this.pluckState.get(key);
        if (last && t - last.t < (last.dir === dir ? CFG.sameDirMs : CFG.reverseMs)) continue;
        this.pluckState.set(key, { t, dir });
        const vel = Math.min(1, 0.35 + 0.65 * Math.sqrt(Math.max(0, speed - CFG.pluckMinSpeed) / 2.5));
        h.lastPluck = t;
        s.hit = t; s.vel = vel; s.pos = pos;
        ev.push({ type: 'pluck', s, speed, vel, pos, at: { x: s.a.x + (s.b.x - s.a.x) * pos, y: s.a.y + (s.b.y - s.a.y) * pos } });
      }
    }
  }
}
