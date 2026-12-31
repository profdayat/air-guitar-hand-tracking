// Suara petikan gitar dengan algoritma Karplus-Strong, berjalan di thread audio.
// Tidak memakai file sampel: derau pendek diputar dalam loop sepanjang satu periode nada.
class GuitarProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.voices = new Map();
    this.port.onmessage = ({ data }) => {
      if (data.type === 'pluck') this.pluck(data);
      else if (data.type === 'mute') { const v = this.voices.get(data.id); if (v) v.gain = 0.9; }
      else if (data.type === 'muteAll') for (const v of this.voices.values()) v.gain = 0.9;
    };
  }

  pluck({ id, freq, vel, pos, pan }) {
    const period = sampleRate / freq;
    const high = Math.min(1, Math.max(0, Math.log2(freq / 82) / 4)); // 0 = E2, 1 = E6
    const damp = 0.42 - 0.2 * high; // senar rendah kehilangan nada tinggi lebih banyak per putaran
    const n = Math.floor(period - damp - 0.1);
    const frac = period - damp - n; // sisa pecahan sampel ditangani allpass supaya nada tidak fals
    const old = this.voices.get(id);

    // Derau: petikan keras lebih terang; posisi petik menghilangkan harmonik tertentu.
    const noise = new Float32Array(n);
    const bright = 0.2 + 0.6 * vel;
    let lp = 0;
    for (let i = 0; i < n; i++) { lp += bright * (Math.random() * 2 - 1 - lp); noise[i] = lp; }
    const comb = Math.max(1, Math.round(n * Math.min(0.5, Math.max(0.08, Math.min(pos, 1 - pos)))));
    const buf = new Float32Array(n);
    let mean = 0;
    for (let i = 0; i < n; i++) { buf[i] = noise[i] - 0.9 * noise[(i - comb + n) % n]; mean += buf[i] / n; }
    let e = 0;
    for (let i = 0; i < n; i++) { buf[i] -= mean; e += buf[i] * buf[i]; }
    const amp = (0.26 * vel) / Math.sqrt(e / n + 1e-9);
    for (let i = 0; i < n; i++) buf[i] *= amp;
    // Senar yang masih bergetar tidak berhenti total saat dipetik lagi.
    if (old && old.n === n) for (let i = 0; i < n; i++) buf[i] += 0.35 * old.buf[(old.i + i) % n];

    const t60 = 6 - 3.5 * high;
    const a = ((pan * 0.6 + 1) * Math.PI) / 4;
    this.voices.delete(id);
    this.voices.set(id, {
      buf, n, i: 0, damp, prev: 0, c: (1 - frac) / (1 + frac), x1: 0, y1: 0,
      gain: 10 ** (-3 / (freq * t60)), l: Math.cos(a), r: Math.sin(a),
    });
    if (this.voices.size > 10) this.voices.delete(this.voices.keys().next().value);
  }

  process(_, [out]) {
    const L = out[0], R = out[1] ?? out[0], len = L.length;
    for (const [id, v] of this.voices) {
      const { buf, n, damp, c, gain, l, r } = v;
      let { i, prev, x1, y1 } = v, peak = 0;
      for (let k = 0; k < len; k++) {
        const x = buf[i];
        const f = (1 - damp) * x + damp * prev;
        prev = x;
        const y = c * (f - y1) + x1;
        x1 = f; y1 = y;
        buf[i] = y * gain;
        if (++i === n) i = 0;
        L[k] += x * l;
        if (R !== L) R[k] += x * r;
        const m = x < 0 ? -x : x;
        if (m > peak) peak = m;
      }
      v.i = i; v.prev = prev; v.x1 = x1; v.y1 = y1;
      v.quiet = peak < 1e-4 ? (v.quiet ?? 0) + len : 0;
      if (v.quiet > n + len) this.voices.delete(id);
    }
    // Pembatas halus agar banyak senar sekaligus tidak pecah.
    for (let k = 0; k < len; k++) { L[k] = Math.tanh(L[k]); if (R !== L) R[k] = Math.tanh(R[k]); }
    return true;
  }
}
registerProcessor('guitar', GuitarProcessor);
