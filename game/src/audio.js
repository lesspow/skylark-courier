// audio.js — every sound is synthesised in WebAudio: a radial engine that
// follows the tachometer, slipstream that follows the airspeed, ring chimes,
// a stall horn, touchdown thumps and little postal jingles. No audio files.

export class SoundBoard {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineNodes = null;
  }

  // Browsers insist on a gesture first; main.js calls this on first input.
  wake() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);
    this.buildEngine();
    this.buildWind();
  }

  buildEngine() {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const sub = ctx.createOscillator();
    sub.type = 'square';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 2.2;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const putter = ctx.createOscillator();          // radial-engine lope
    putter.type = 'sine';
    putter.frequency.value = 11;
    const putterGain = ctx.createGain();
    putterGain.gain.value = 0;
    putter.connect(putterGain);
    putterGain.connect(gain.gain);
    osc.connect(filter); sub.connect(filter);
    filter.connect(gain); gain.connect(this.master);
    osc.start(); sub.start(); putter.start();
    this.engineNodes = { osc, sub, filter, gain, putter, putterGain };
  }

  buildWind() {
    const ctx = this.ctx;
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {                  // pinkish noise
      const white = Math.random() * 2 - 1;
      last = last * 0.94 + white * 0.06;
      data[i] = last * 3.2;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 700;
    filter.Q.value = 0.6;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter); filter.connect(gain); gain.connect(this.master);
    src.start();
    this.windNodes = { filter, gain };
  }

  // Called every frame with the flight state.
  update(s, flying) {
    if (!this.ctx || !this.engineNodes) return;
    const t = this.ctx.currentTime;
    const e = this.engineNodes;
    const rpm = flying ? s.rpm : 0;
    e.osc.frequency.setTargetAtTime(38 + rpm * 96, t, 0.06);
    e.sub.frequency.setTargetAtTime(19 + rpm * 48, t, 0.06);
    e.filter.frequency.setTargetAtTime(300 + rpm * 1150, t, 0.08);
    e.gain.gain.setTargetAtTime(flying ? 0.028 + rpm * 0.085 : 0, t, 0.09);
    e.putter.frequency.setTargetAtTime(7 + rpm * 17, t, 0.1);
    e.putterGain.gain.setTargetAtTime(flying ? 0.02 * (1 - rpm * 0.6) : 0, t, 0.1);
    const wind = flying ? Math.min(0.16, Math.max(0, (s.speed - 18) / 420)) : 0;
    this.windNodes.gain.gain.setTargetAtTime(wind, t, 0.12);
    this.windNodes.filter.frequency.setTargetAtTime(480 + s.speed * 9, t, 0.12);
  }

  tone(freq, dur, type = 'sine', vol = 0.16, when = 0, slideTo = null) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain); gain.connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.05);
  }

  noiseBurst(dur, vol, freq) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.value = vol;
    src.connect(filter); filter.connect(gain); gain.connect(this.master);
    src.start();
  }

  ringChime(centred, streak) {
    const base = 660 * Math.pow(1.059, Math.min(streak, 8));
    this.tone(base, 0.34, 'sine', 0.18);
    this.tone(base * 1.5, 0.4, 'sine', 0.13, 0.05);
    if (centred) this.tone(base * 2, 0.5, 'triangle', 0.14, 0.1);
  }

  ringMiss() { this.tone(196, 0.3, 'triangle', 0.12, 0, 147); }
  stallHorn() { this.tone(740, 0.16, 'square', 0.045); }
  touchdown(sink) {
    this.noiseBurst(0.22, Math.min(0.5, 0.12 + sink * 0.09), 320);
    this.tone(64, 0.3, 'sine', Math.min(0.4, 0.1 + sink * 0.06), 0, 40);
  }
  crash() {
    this.noiseBurst(0.9, 0.55, 900);
    this.tone(90, 0.9, 'sawtooth', 0.22, 0, 32);
  }
  engineSputter() {
    for (let i = 0; i < 5; i++) this.noiseBurst(0.07, 0.1, 500);
  }
  uiClick() { this.tone(880, 0.07, 'triangle', 0.08); }
  fanfare(good) {
    const notes = good ? [523, 659, 784, 1047] : [392, 370, 349, 311];
    notes.forEach((n, i) => this.tone(n, 0.42, 'triangle', 0.15, i * 0.13));
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  }
}
