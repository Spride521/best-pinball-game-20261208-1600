// audio.js — all sounds are synthesised with WebAudio: no audio files,
// no network, nothing but oscillators and a noise buffer.

export class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
  }
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.35;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }
  tone(freq, dur, type = 'sine', vol = 0.5, slideTo = null, delay = 0) {
    if (this.muted || !this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  noise(dur, vol = 0.3, delay = 0) {
    if (this.muted || !this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(g); g.connect(this.master);
    src.start(t0);
  }
  flipper() { this.tone(190, 0.07, 'square', 0.22, 320); }
  bumper() { this.tone(740, 0.12, 'sine', 0.5, 220); this.noise(0.05, 0.12); }
  sling() { this.tone(320, 0.08, 'triangle', 0.4, 180); }
  target() { this.tone(660, 0.1, 'triangle', 0.45, 990); }
  rollover() { this.tone(990, 0.09, 'sine', 0.4, 1320); }
  ramp() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.1, 'triangle', 0.35, null, i * 0.06)); }
  skill() { [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.12, 'sine', 0.4, null, i * 0.07)); }
  launch() { this.noise(0.25, 0.25); this.tone(220, 0.25, 'sawtooth', 0.15, 660); }
  drain() { [392, 311, 233, 175].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.35, null, i * 0.1)); }
  multiball() { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.16, 'square', 0.25, null, i * 0.08)); }
  gameOver() { [523, 440, 392, 330, 262].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.35, null, i * 0.13)); }
  extraBall() { [660, 880, 1100].forEach((f, i) => this.tone(f, 0.12, 'sine', 0.4, null, i * 0.07)); }
}
