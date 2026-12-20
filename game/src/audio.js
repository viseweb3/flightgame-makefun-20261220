// audio.js — every sound is synthesized live with WebAudio: a puttering
// radial engine, slipstream wind, the stall horn, parcel whoosh, arch chimes,
// delivery bells and a little harmonica-ish fanfare. No audio files.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engine = null;
    this.wind = null;
  }

  // Must be called from a user gesture; safe to call repeatedly.
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, chopped by a putter LFO.
    const engGain = ctx.createGain(); engGain.gain.value = 0;
    const engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass'; engFilter.frequency.value = 420; engFilter.Q.value = 2.2;
    const oscA = ctx.createOscillator(); oscA.type = 'sawtooth'; oscA.frequency.value = 62;
    const oscB = ctx.createOscillator(); oscB.type = 'square'; oscB.frequency.value = 31;
    const putter = ctx.createOscillator(); putter.type = 'sine'; putter.frequency.value = 13;
    const putterGain = ctx.createGain(); putterGain.gain.value = 0.35;
    const chop = ctx.createGain(); chop.gain.value = 0.72;
    putter.connect(putterGain); putterGain.connect(chop.gain);
    oscA.connect(engFilter); oscB.connect(engFilter);
    engFilter.connect(chop); chop.connect(engGain); engGain.connect(this.master);
    oscA.start(); oscB.start(); putter.start();
    this.engine = { oscA, oscB, putter, engFilter, engGain };

    // Wind: looped filtered noise, gain follows airspeed.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {           // pinkish noise
      const white = Math.random() * 2 - 1;
      last = last * 0.94 + white * 0.06;
      data[i] = last * 3.2;
    }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass'; windFilter.frequency.value = 640; windFilter.Q.value = 0.55;
    const windGain = ctx.createGain(); windGain.gain.value = 0;
    src.connect(windFilter); windFilter.connect(windGain); windGain.connect(this.master);
    src.start();
    this.wind = { windFilter, windGain };
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.85;
  }

  // throttle 0..1, speed m/s, running = engine turning.
  updateFlight(throttle, speed, running) {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime;
    const rpm = running ? 0.32 + throttle * 0.95 : 0;
    this.engine.oscA.frequency.setTargetAtTime(46 + rpm * 88, t, 0.08);
    this.engine.oscB.frequency.setTargetAtTime(23 + rpm * 44, t, 0.08);
    this.engine.putter.frequency.setTargetAtTime(9 + rpm * 17, t, 0.08);
    this.engine.engFilter.frequency.setTargetAtTime(300 + throttle * 780, t, 0.1);
    this.engine.engGain.gain.setTargetAtTime(running ? 0.055 + throttle * 0.085 : 0, t, 0.12);
    this.wind.windGain.gain.setTargetAtTime(Math.min(0.16, speed * 0.0016), t, 0.15);
    this.wind.windFilter.frequency.setTargetAtTime(420 + speed * 7, t, 0.15);
  }

  tone(freq, when, dur, type = 'sine', vol = 0.16, slideTo = null) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  noiseBurst(when, dur, freq, vol) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const len = Math.max(1, (dur * ctx.sampleRate) | 0);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0);
  }

  archChime(combo) {           // lanterns ring as you thread the arch
    const base = 660 * Math.pow(1.059, Math.min(combo, 8));
    this.tone(base, 0, 0.5, 'sine', 0.16);
    this.tone(base * 1.5, 0.07, 0.55, 'sine', 0.13);
    this.tone(base * 2, 0.14, 0.7, 'triangle', 0.1);
  }
  parcelDrop() { this.tone(880, 0, 0.65, 'sine', 0.07, 190); }
  deliveryBell(deadCentre) {   // the pad crew rings the yard bell
    this.tone(1180, 0, 0.9, 'triangle', 0.16);
    this.tone(1568, 0.16, 1.0, 'triangle', 0.14);
    if (deadCentre) this.tone(2093, 0.32, 1.2, 'sine', 0.13);
  }
  missThud() { this.noiseBurst(0, 0.28, 240, 0.22); this.tone(96, 0, 0.3, 'sine', 0.14, 52); }
  scrape() { this.noiseBurst(0, 0.4, 900, 0.2); }
  crash() {
    this.noiseBurst(0, 0.9, 320, 0.4);
    this.tone(70, 0, 1.1, 'sawtooth', 0.18, 30);
  }
  stallHorn() { this.tone(392, 0, 0.22, 'square', 0.045); }
  refuelClank() { this.tone(523, 0, 0.18, 'triangle', 0.12); this.tone(784, 0.12, 0.3, 'triangle', 0.12); }
  click() { this.tone(740, 0, 0.08, 'triangle', 0.08); }
  fanfare() {                  // home before dark: a short harmonica lick
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => {
      this.tone(f, i * 0.17, 0.42, 'triangle', 0.15);
      this.tone(f / 2, i * 0.17, 0.42, 'sine', 0.07);
    });
  }
}
