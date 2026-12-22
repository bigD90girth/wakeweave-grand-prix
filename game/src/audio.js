// audio.js — procedural WebAudio: engine hum that follows speed, drift hiss,
// boost whoosh, item chimes, hit thud, countdown beeps, finish fanfare.
// No assets, starts on first user gesture, silently absent where unsupported.

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.engine = null;
    this.muted = false;
  }
  ensure() {
    if (this.ctx || typeof window === 'undefined' || !window.AudioContext) return;
    try {
      this.ctx = new window.AudioContext();
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(ctx.destination);
      // Engine: two detuned saws through a lowpass, pitch set per frame.
      this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0;
      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = 700;
      this.osc1 = ctx.createOscillator(); this.osc1.type = 'sawtooth';
      this.osc2 = ctx.createOscillator(); this.osc2.type = 'square';
      this.osc1.connect(this.engineFilter); this.osc2.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain); this.engineGain.connect(this.master);
      this.osc1.start(); this.osc2.start();
      // Drift hiss: looping filtered noise, gain set per frame.
      const len = ctx.sampleRate;
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noise = ctx.createBufferSource(); this.noise.buffer = buffer; this.noise.loop = true;
      this.noiseFilter = ctx.createBiquadFilter();
      this.noiseFilter.type = 'bandpass'; this.noiseFilter.frequency.value = 2400;
      this.noiseGain = ctx.createGain(); this.noiseGain.gain.value = 0;
      this.noise.connect(this.noiseFilter); this.noiseFilter.connect(this.noiseGain);
      this.noiseGain.connect(this.master);
      this.noise.start();
    } catch { this.ctx = null; }
  }
  setEngine(speedRatio, drifting, racing) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = 55 + speedRatio * 165;
    this.osc1.frequency.setTargetAtTime(base, t, 0.05);
    this.osc2.frequency.setTargetAtTime(base * 1.5 + 3, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(500 + speedRatio * 1600, t, 0.08);
    this.engineGain.gain.setTargetAtTime(racing && !this.muted ? 0.05 + speedRatio * 0.05 : 0, t, 0.1);
    this.noiseGain.gain.setTargetAtTime(drifting && !this.muted ? 0.06 : 0, t, 0.06);
  }
  tone(freq, dur, type = 'sine', vol = 0.16, slideTo = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator(); osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain); gain.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }
  beep(final) { this.tone(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.14); }
  boost() { this.tone(300, 0.45, 'sawtooth', 0.1, 980); }
  weaveCross(n) { this.tone(520 + n * 160, 0.16, 'sine', 0.16); }
  weaveBank() { [660, 880, 1320].forEach((f, i) => this.tone(f, 0.28, 'triangle', 0.18, null, i * 0.07)); }
  itemGet() { [784, 988, 1175].forEach((f, i) => this.tone(f, 0.14, 'square', 0.07, null, i * 0.06)); }
  itemUse() { this.tone(500, 0.2, 'triangle', 0.14, 900); }
  hit() { this.tone(160, 0.35, 'sawtooth', 0.2, 60); }
  shieldPop() { this.tone(900, 0.25, 'sine', 0.16, 300); }
  lap(final) { this.tone(final ? 1047 : 784, 0.3, 'triangle', 0.16); this.tone(final ? 1568 : 1047, 0.4, 'triangle', 0.16, null, 0.14); }
  fanfare() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, 0.34, 'triangle', 0.18, null, i * 0.13)); }
  click() { this.tone(700, 0.06, 'square', 0.06); }
}
