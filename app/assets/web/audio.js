/* Motor de áudio do Palco: remove a voz (centro do estéreo), muda o tom,
   escolhe canal (voz guia em karaokês de dois canais) e dá nota pelo microfone. */
(function () {
  'use strict';

  class AudioEngine {
    constructor(media) {
      this.media = media;
      this.ctx = null;
      this.ready = false;
      this.vocal = 1;        // 1 = voz original, 0 = voz removida
      this.channel = 'stereo';
      this.semitones = 0;
      this.shifter = null;
      this.monoChecks = [];
    }

    async init() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('Sem Web Audio');
      let ctx;
      try { ctx = new AC({ latencyHint: 'playback' }); } catch (e) { ctx = new AC(); }
      this.ctx = ctx;
      const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
      const src = ctx.createMediaElementSource(this.media);
      const sp = ctx.createChannelSplitter(2);
      // força estéreo: arquivos mono viram L=R (e a remoção de voz é detectada como impossível)
      const up = g(1);
      up.channelCount = 2; up.channelCountMode = 'explicit'; up.channelInterpretation = 'speakers';
      src.connect(up); up.connect(sp);

      // meio (M) e lados (S)
      const lm = g(0.5), rm = g(0.5), ls = g(0.5), rs = g(-0.5);
      const mid = g(1), side = g(1);
      sp.connect(lm, 0); sp.connect(rm, 1); sp.connect(ls, 0); sp.connect(rs, 1);
      lm.connect(mid); rm.connect(mid); ls.connect(side); rs.connect(side);

      // graves do centro voltam (baixo e bumbo costumam ficar no meio)
      const lp1 = ctx.createBiquadFilter(), lp2 = ctx.createBiquadFilter();
      [lp1, lp2].forEach((f) => { f.type = 'lowpass'; f.frequency.value = 120; f.Q.value = 0.707; });
      mid.connect(lp1); lp1.connect(lp2);
      // um pouco de brilho do centro (pratos), abaixo da faixa da voz
      const hp1 = ctx.createBiquadFilter(), hp2 = ctx.createBiquadFilter();
      [hp1, hp2].forEach((f) => { f.type = 'highpass'; f.frequency.value = 11500; f.Q.value = 0.707; });
      const air = g(0.3);
      mid.connect(hp1); hp1.connect(hp2); hp2.connect(air);

      // Lados (L−R) com a mesma polaridade nos dois canais: funciona também em
      // TVs e caixas de som mono (com polaridade invertida os instrumentos se cancelariam).
      const karaL = g(1.3), karaR = g(1.3);
      side.connect(karaL); lp2.connect(karaL); air.connect(karaL);
      side.connect(karaR); lp2.connect(karaR); air.connect(karaR);

      // matriz de mistura → saída estéreo
      const m = this.m = { LL: g(1), RL: g(0), KL: g(0), LR: g(0), RR: g(1), KR: g(0) };
      const merger = ctx.createChannelMerger(2);
      sp.connect(m.LL, 0); m.LL.connect(merger, 0, 0);
      sp.connect(m.RL, 1); m.RL.connect(merger, 0, 0);
      karaL.connect(m.KL); m.KL.connect(merger, 0, 0);
      sp.connect(m.LR, 0); m.LR.connect(merger, 0, 1);
      sp.connect(m.RR, 1); m.RR.connect(merger, 0, 1);
      karaR.connect(m.KR); m.KR.connect(merger, 0, 1);
      this.merger = merger;

      this.master = g(1);
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.8;
      this.master.connect(this.analyser);
      this.master.connect(ctx.destination);

      // referência da voz original (para a nota): centro, faixa da voz
      const vh = ctx.createBiquadFilter(); vh.type = 'highpass'; vh.frequency.value = 180;
      const vl = ctx.createBiquadFilter(); vl.type = 'lowpass'; vl.frequency.value = 2500;
      const vsub = g(1);
      mid.connect(vsub);
      vsub.connect(vh); vh.connect(vl);
      this.refAnalyser = ctx.createAnalyser();
      this.refAnalyser.fftSize = 2048;
      vl.connect(this.refAnalyser);

      // medidores L e R para detectar arquivo mono
      this.anL = ctx.createAnalyser(); this.anL.fftSize = 1024;
      this.anR = ctx.createAnalyser(); this.anR.fftSize = 1024;
      sp.connect(this.anL, 0); sp.connect(this.anR, 1);

      try {
        if (ctx.audioWorklet) {
          await ctx.audioWorklet.addModule('/web/pitch-worklet.js');
          this.shifter = new AudioWorkletNode(ctx, 'palco-pitch-shifter', { outputChannelCount: [2] });
        }
      } catch (e) {
        console.warn('Tom indisponível', e);
        this.shifter = null;
      }
      this.ready = true;
      this.route();
      this.apply(true);
    }

    get canShiftPitch() { return !!this.shifter; }

    route() {
      if (!this.ready) return;
      try { this.merger.disconnect(); } catch (e) {}
      if (this.shifter) try { this.shifter.disconnect(); } catch (e) {}
      if (this.shifter && this.semitones !== 0) {
        this.merger.connect(this.shifter);
        this.shifter.connect(this.master);
      } else {
        this.merger.connect(this.master);
      }
    }

    resume() {
      if (this.ctx && this.ctx.state !== 'running') return this.ctx.resume().catch(() => {});
      return Promise.resolve();
    }

    set(opts) {
      if (opts.vocal != null) this.vocal = Math.max(0, Math.min(1, opts.vocal));
      if (opts.channel) this.channel = opts.channel;
      if (opts.semitones != null) {
        const changed = (this.semitones === 0) !== (opts.semitones === 0);
        this.semitones = Math.max(-7, Math.min(7, opts.semitones));
        if (changed) this.route();
      }
      this.apply(false);
    }

    apply(instant) {
      if (!this.ready) return;
      const m = this.m, t = this.ctx.currentTime, tc = instant ? 0.001 : 0.06;
      const setg = (node, v) => { node.gain.cancelScheduledValues(t); node.gain.setTargetAtTime(v, t, tc); };
      let LL = 0, RL = 0, KL = 0, LR = 0, RR = 0, KR = 0;
      if (this.channel === 'left') { LL = 1; LR = 1; }
      else if (this.channel === 'right') { RL = 1; RR = 1; }
      else { LL = this.vocal; RR = this.vocal; KL = 1 - this.vocal; KR = 1 - this.vocal; }
      setg(m.LL, LL); setg(m.RL, RL); setg(m.KL, KL); setg(m.LR, LR); setg(m.RR, RR); setg(m.KR, KR);
      if (this.shifter) {
        const p = this.shifter.parameters.get('ratio');
        p.setValueAtTime(Math.pow(2, this.semitones / 12), t);
      }
    }

    /** Mede se o áudio é mono (L≈R). Retorna null enquanto não sabe. */
    sampleMono() {
      if (!this.ready || this.media.paused) return null;
      const a = new Float32Array(this.anL.fftSize), b = new Float32Array(this.anR.fftSize);
      this.anL.getFloatTimeDomainData(a);
      this.anR.getFloatTimeDomainData(b);
      let sum = 0, diff = 0;
      for (let i = 0; i < a.length; i++) { sum += (a[i] + b[i]) * (a[i] + b[i]); diff += (a[i] - b[i]) * (a[i] - b[i]); }
      if (sum < 1e-4) return null;
      this.monoChecks.push(diff / sum);
      if (this.monoChecks.length < 8) return null;
      const avg = this.monoChecks.reduce((x, y) => x + y, 0) / this.monoChecks.length;
      return avg < 0.002;
    }

    resetMono() { this.monoChecks = []; }
  }

  // ------------------------------------------------------------------ detecção de altura (YIN simplificado)

  function detectPitch(buf, sampleRate) {
    // reduz pela metade para economizar CPU
    const n = buf.length >> 1;
    const x = new Float32Array(n);
    let rms = 0;
    for (let i = 0; i < n; i++) { x[i] = (buf[2 * i] + buf[2 * i + 1]) * 0.5; rms += x[i] * x[i]; }
    rms = Math.sqrt(rms / n);
    if (rms < 0.006) return { f: 0, c: 0, rms };
    const sr = sampleRate / 2;
    const minT = Math.floor(sr / 1000), maxT = Math.min(Math.floor(sr / 75), (n >> 1) - 1);
    const W = n - maxT;
    const d = new Float32Array(maxT + 1);
    for (let tau = minT; tau <= maxT; tau++) {
      let s = 0;
      for (let i = 0; i < W; i++) { const v = x[i] - x[i + tau]; s += v * v; }
      d[tau] = s;
    }
    // diferença normalizada cumulativa
    let run = 0, best = -1;
    const cm = new Float32Array(maxT + 1);
    for (let tau = 1; tau <= maxT; tau++) {
      if (tau < minT) { cm[tau] = 1; continue; }
      run += d[tau];
      cm[tau] = run > 0 ? d[tau] * (tau - minT + 1) / run : 1;
    }
    for (let tau = minT + 1; tau < maxT; tau++) {
      if (cm[tau] < 0.18) {
        while (tau + 1 < maxT && cm[tau + 1] < cm[tau]) tau++;
        best = tau; break;
      }
    }
    if (best < 0) return { f: 0, c: 0, rms };
    const a = cm[best - 1], b = cm[best], c = cm[best + 1];
    const shift = (a - c) / (2 * (a - 2 * b + c) || 1);
    const period = best + (isFinite(shift) ? Math.max(-1, Math.min(1, shift)) : 0);
    return { f: sr / period, c: 1 - b, rms };
  }

  const midi = (f) => 69 + 12 * Math.log2(f / 440);

  // ------------------------------------------------------------------ nota pelo microfone

  class Scorer {
    constructor(engine) {
      this.engine = engine;
      this.stream = null;
      this.micAn = null;
      this.active = false;
      this.reset();
    }

    get available() { return !!this.micAn; }

    async start() {
      if (this.micAn) return true;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Microfone indisponível neste aparelho');
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true }
      });
      const ctx = this.engine.ctx;
      const src = ctx.createMediaStreamSource(this.stream);
      this.micAn = ctx.createAnalyser();
      this.micAn.fftSize = 2048;
      src.connect(this.micAn);
      this.buf = new Float32Array(2048);
      this.rbuf = new Float32Array(2048);
      return true;
    }

    stop() {
      if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
      this.micAn = null;
    }

    reset() {
      this.frames = 0; this.sung = 0; this.tuneSum = 0; this.tuneN = 0; this.refN = 0; this.hit = 0;
      this.floor = 0.01; this.timeline = [];
    }

    /** chamado ~12x por segundo durante a música. lineActive: há letra para cantar agora (ou null sem letra). */
    tick(lineActive) {
      if (!this.micAn) return;
      this.micAn.getFloatTimeDomainData(this.buf);
      const mic = detectPitch(this.buf, this.engine.ctx.sampleRate);
      let active = lineActive;
      let ref = null;
      if (this.engine.refAnalyser) {
        this.engine.refAnalyser.getFloatTimeDomainData(this.rbuf);
        ref = detectPitch(this.rbuf, this.engine.ctx.sampleRate);
        if (active == null) active = ref.rms > 0.02;
      }
      if (!active) {
        this.floor = this.floor * 0.95 + mic.rms * 0.05;
        return;
      }
      this.frames++;
      const voiced = mic.rms > Math.max(0.012, this.floor * 2.2);
      if (voiced) this.sung++;
      if (voiced && mic.f > 70 && mic.c > 0.6) {
        const mm = midi(mic.f);
        const dev = Math.abs(mm - Math.round(mm)) * 100; // centésimos de semitom
        this.tuneSum += 1 - Math.min(dev, 50) / 50;
        this.tuneN++;
        if (ref && ref.f > 70 && ref.c > 0.75) {
          this.refN++;
          const r = midi(ref.f) + this.engine.semitones;
          let dd = ((mm - r) % 12 + 12) % 12;
          dd = Math.min(dd, 12 - dd);
          if (dd <= 0.6) this.hit += 1; else if (dd <= 1.2) this.hit += 0.5;
        }
      }
    }

    result() {
      if (this.frames < 20) return null;
      const activity = this.sung / this.frames;
      const tune = this.tuneN > 10 ? this.tuneSum / this.tuneN : 0.5;
      const match = this.refN > 25 ? this.hit / this.refN : tune;
      const raw = 0.45 * activity + 0.25 * tune + 0.30 * match;
      let score = activity < 0.08 ? 2 + activity * 25 : 4.5 + 5.5 * Math.pow(Math.min(1, raw * 1.15), 0.8);
      score = Math.max(0, Math.min(10, score));
      return { score: Math.round(score * 10) / 10, activity, tune, match };
    }
  }

  window.PalcoAudio = { AudioEngine, Scorer, detectPitch };
})();
