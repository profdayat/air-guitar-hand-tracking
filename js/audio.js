import { midiToFreq } from './engine.js';

export class Guitar {
  async start() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    await this.ctx.audioWorklet.addModule(new URL('./pluck-worklet.js', import.meta.url));
    const c = this.ctx;
    this.node = new AudioWorkletNode(c, 'guitar', { numberOfInputs: 0, outputChannelCount: [2] });
    // Resonansi badan gitar akustik. Filter ini tidak menambah jeda.
    let tail = this.node;
    for (const [type, frequency, Q, gain] of [['highpass', 65, 0.7, 0], ['peaking', 108, 1.6, 5], ['peaking', 215, 1.8, 4], ['peaking', 2600, 0.9, 2.5], ['highshelf', 6500, 0.7, -7]]) {
      const f = new BiquadFilterNode(c, { type, frequency, Q, gain });
      tail.connect(f); tail = f;
    }
    this.master = new GainNode(c, { gain: 0.85 });
    tail.connect(this.master);
    const verb = new ConvolverNode(c, { buffer: this.#room(1.1) });
    tail.connect(verb).connect(new GainNode(c, { gain: 0.16 })).connect(this.master);
    this.master.connect(c.destination);
    await c.resume();
  }
  #room(sec) {
    const n = Math.floor(sec * this.ctx.sampleRate), b = this.ctx.createBuffer(2, n, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) { lp += 0.35 * (Math.random() * 2 - 1 - lp); d[i] = lp * (1 - i / n) ** 3; }
    }
    return b;
  }
  pluck(id, midi, vel, pos = 0.25, x = 0.5) {
    this.node.port.postMessage({ type: 'pluck', id, freq: midiToFreq(midi), vel, pos, pan: x * 2 - 1 });
  }
  mute(id) { this.node.port.postMessage(id === undefined ? { type: 'muteAll' } : { type: 'mute', id }); }
  get latencyMs() { return ((this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0)) * 1000; }
}
