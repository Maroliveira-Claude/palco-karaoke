/* Mudança de tom em tempo real (linha de atraso com duas leituras e crossfade). */
class PalcoPitchShifter extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'ratio', defaultValue: 1, minValue: 0.5, maxValue: 2, automationRate: 'k-rate' }];
  }

  constructor() {
    super();
    this.win = Math.round(sampleRate * 0.07);
    this.size = 1;
    while (this.size < this.win * 2 + 8) this.size <<= 1;
    this.mask = this.size - 1;
    this.bufs = [new Float32Array(this.size), new Float32Array(this.size)];
    this.w = 0;
    this.phase = 0;
  }

  read(buf, pos) {
    const i = Math.floor(pos);
    const f = pos - i;
    const a = buf[i & this.mask], b = buf[(i + 1) & this.mask];
    return a + (b - a) * f;
  }

  process(inputs, outputs, params) {
    const input = inputs[0], output = outputs[0];
    if (!output || !output.length) return true;
    const n = output[0].length;
    const ratio = params.ratio[0];
    const chans = Math.min(2, output.length);
    if (Math.abs(ratio - 1) < 1e-4) {
      for (let c = 0; c < chans; c++) {
        const src = input && input[c] ? input[c] : (input && input[0]);
        if (src) output[c].set(src); else output[c].fill(0);
      }
      return true;
    }
    const step = (1 - ratio) / this.win;
    const win = this.win;
    let phase = this.phase, w = this.w;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < chans; c++) {
        const src = input && (input[c] || input[0]);
        this.bufs[c][w & this.mask] = src ? src[i] : 0;
      }
      const p2 = (phase + 0.5) % 1;
      const d1 = 2 + phase * win, d2 = 2 + p2 * win;
      const g1 = Math.sin(Math.PI * phase), g2 = Math.sin(Math.PI * p2);
      const a = g1 * g1, b = g2 * g2;
      for (let c = 0; c < chans; c++) {
        const buf = this.bufs[c];
        output[c][i] = a * this.read(buf, w - d1) + b * this.read(buf, w - d2);
      }
      w++;
      phase += step;
      if (phase >= 1) phase -= 1; else if (phase < 0) phase += 1;
    }
    this.phase = phase;
    this.w = w & 0x3fffffff;
    return true;
  }
}

registerProcessor('palco-pitch-shifter', PalcoPitchShifter);
