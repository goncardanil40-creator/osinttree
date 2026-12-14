// audio.js — все звуки синтезируются через WebAudio API (никаких внешних файлов).
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this.engine = null;
    this.wind = null;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { this.enabled = false; return; }
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    this._makeWind();
    this._makeEngine();
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  setEnabled(v) {
    this.enabled = v;
    if (this.master) this.master.gain.setTargetAtTime(v ? 0.55 : 0, this.ctx.currentTime, 0.1);
  }

  /* ----------------------------- ветер ----------------------------- */
  _makeWind() {
    const ctx = this.ctx;
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.96 + white * 0.04;
      data[i] = last * 3.2;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 620;
    const g = ctx.createGain();
    g.gain.value = 0.09;
    src.connect(lp).connect(g).connect(this.master);
    src.start();
    // медленная модуляция «порывов»
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.045;
    lfo.connect(lfoGain).connect(g.gain);
    lfo.start();
    this.wind = { gain: g, filter: lp };
  }

  /* ---------------------------- двигатель -------------------------- */
  _makeEngine() {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = 0;
    // низкий «рокот»: пила + шум через фильтр
    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 62;
    const osc2 = ctx.createOscillator();
    osc2.type = 'square';
    osc2.frequency.value = 95;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    lp.Q.value = 4;
    const noise = ctx.createBufferSource();
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * 0.35;
    noise.buffer = nb;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.value = 0.18;

    osc1.connect(lp);
    osc2.connect(lp);
    lp.connect(g);
    noise.connect(bp).connect(ng).connect(g);
    g.connect(this.master);
    osc1.start(); osc2.start(); noise.start();
    this.engine = { gain: g, osc1, osc2, lp, running: false, level: 0 };
  }

  startEngine() {
    this.init();
    if (!this.engine) return;
    const now = this.ctx.currentTime;
    this.engine.running = true;
    this.engine.gain.gain.cancelScheduledValues(now);
    this.engine.gain.gain.setTargetAtTime(0.26, now, 0.5);
    // раскрутка
    this.engine.osc1.frequency.setTargetAtTime(108, now, 1.2);
    this.engine.osc2.frequency.setTargetAtTime(162, now, 1.2);
    this.engine.lp.frequency.setTargetAtTime(900, now, 1.4);
  }

  stopEngine() {
    if (!this.engine || !this.engine.running) return;
    const now = this.ctx.currentTime;
    this.engine.running = false;
    this.engine.gain.gain.setTargetAtTime(0, now, 0.4);
    this.engine.osc1.frequency.setTargetAtTime(62, now, 0.8);
    this.engine.osc2.frequency.setTargetAtTime(95, now, 0.8);
    this.engine.lp.frequency.setTargetAtTime(420, now, 0.8);
  }

  /** Динамика оборотов: 0..1 */
  setEngineLoad(v) {
    if (!this.engine || !this.engine.running) return;
    const now = this.ctx.currentTime;
    this.engine.osc1.frequency.setTargetAtTime(104 + v * 26, now, 0.25);
    this.engine.osc2.frequency.setTargetAtTime(158 + v * 34, now, 0.25);
  }

  /* --------------------------- эффекты ----------------------------- */
  _click({ freq = 1400, dur = 0.05, type = 'square', gain = 0.2 } = {}) {
    this.init();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g).connect(this.master);
    o.start(now);
    o.stop(now + dur + 0.02);
  }

  _noiseBurst({ dur = 0.18, freq = 1800, q = 1.2, gain = 0.28 } = {}) {
    this.init();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(bp).connect(g).connect(this.master);
    src.start(now);
  }

  snap() {
    this._click({ freq: 2200, dur: 0.035, type: 'square', gain: 0.16 });
    this._noiseBurst({ dur: 0.12, freq: 2400, q: 2, gain: 0.18 });
  }

  unscrew() {
    this._noiseBurst({ dur: 0.32, freq: 1300, q: 3, gain: 0.2 });
    this._click({ freq: 420, dur: 0.12, type: 'sawtooth', gain: 0.08 });
  }

  error() {
    this._click({ freq: 180, dur: 0.16, type: 'sawtooth', gain: 0.14 });
  }

  success() {
    // восходящее арпеджио
    [523, 659, 784, 1046].forEach((f, i) => {
      setTimeout(() => this._click({ freq: f, dur: 0.22, type: 'triangle', gain: 0.16 }), i * 110);
    });
  }

  milestone() {
    [392, 523, 659].forEach((f, i) => {
      setTimeout(() => this._click({ freq: f, dur: 0.3, type: 'sine', gain: 0.12 }), i * 90);
    });
  }

  explode() {
    this.init();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.9);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const k = 1 - i / len;
      d[i] = (Math.random() * 2 - 1) * Math.pow(k, 2.2);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2400, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + 0.8);
    const g = ctx.createGain();
    g.gain.value = 0.4;
    src.connect(lp).connect(g).connect(this.master);
    src.start(t);
    this._click({ freq: 90, dur: 0.4, type: 'sine', gain: 0.3 });
  }
}
