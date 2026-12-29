// Plucked strings by the Karplus-Strong algorithm: a burst of noise goes round a short
// delay line, and a gentle low-pass filter in the loop turns it into a ringing string.

export function renderPluck(sr, freq, bright, seed = 1) {
  const w = (2 * Math.PI * freq) / sr;
  const S = (0.5 - 0.32 * bright) * Math.min(1, 420 / freq); // loop damping: less when plucked hard or high up
  const re = 1 - S + S * Math.cos(w), im = S * Math.sin(w);
  const filterDelay = Math.atan2(im, re) / w;
  const ring = Math.min(6, Math.max(1.3, 6 * Math.sqrt(110 / freq)));  // seconds to fall 60 dB
  const loss = Math.min(0.9999, Math.pow(10, -3 / (freq * ring)) / Math.hypot(re, im));

  // The delay must be a fraction of a sample long to be in tune: an all-pass does the rest.
  const period = sr / freq - filterDelay;
  const N = Math.floor(period - 0.3);
  const frac = period - N;
  const c = Math.sin(((1 - frac) * w) / 2) / Math.sin(((1 + frac) * w) / 2);

  let s = seed * 7919 + 17;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const line = new Float32Array(N), raw = new Float32Array(N);
  const soft = 0.75 - 0.6 * bright;                    // soft plucks start with duller noise
  let lp = 0, mean = 0;
  for (let i = 0; i < N * 2; i++) { lp = rand() * (1 - soft) + lp * soft; raw[i % N] = lp; }
  const pick = Math.max(1, Math.round(N * 0.18));      // plucking near one end hollows the tone
  for (let i = 0; i < N; i++) { line[i] = raw[i] - 0.8 * raw[(i + N - pick) % N]; mean += line[i] / N; }
  // Short random bursts can happen to hold almost none of the note itself, so top it up.
  let c1 = 0, s1 = 0, power = 0;
  for (let i = 0; i < N; i++) {
    line[i] -= mean; power += (line[i] * line[i]) / N;
    c1 += (2 / N) * line[i] * Math.cos((2 * Math.PI * i) / N); s1 += (2 / N) * line[i] * Math.sin((2 * Math.PI * i) / N);
  }
  const has = Math.hypot(c1, s1), more = Math.max(0, 0.9 * Math.sqrt(power) - has) / (has || 1);
  for (let i = 0; i < N; i++) line[i] += more * (c1 * Math.cos((2 * Math.PI * i) / N) + s1 * Math.sin((2 * Math.PI * i) / N));

  const len = Math.floor(sr * Math.min(4, ring * 0.85));
  const out = new Float32Array(len);
  let p = 0, x1 = 0, a1 = 0, y1 = 0, peak = 0;
  for (let i = 0; i < len; i++) {
    const x = line[p];
    out[i] = x;
    if (x > peak) peak = x; else if (-x > peak) peak = -x;
    const f = loss * ((1 - S) * x + S * x1); x1 = x;
    const y = c * f + a1 - c * y1; a1 = f; y1 = y;
    line[p] = y;
    if (++p === N) p = 0;
  }
  const fade = Math.floor(sr * 0.08), k = 0.9 / (peak || 1);
  for (let i = 0; i < len; i++) out[i] *= k * Math.min(1, (len - i) / fade, (i + 1) / 24);
  return out;
}

export const midiToFreq = m => 440 * Math.pow(2, (m - 69) / 12);

export class Sound {
  constructor() { this.ctx = null; this.cache = new Map(); this.voices = new Map(); }

  // Call from every tap: iPad Safari starts silent and pauses audio after calls or app switches.
  wake() {
    this.asked = performance.now();
    if (!this.ctx) this.build();
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  build() {
    // Without this the iPad's silent mode also silences the strings.
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = (this.ctx = new Ctx({ latencyHint: 'interactive' }));
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -14; limit.ratio.value = 8; limit.attack.value = 0.002; limit.release.value = 0.2;
    limit.connect(ctx.destination);
    const body = ctx.createBiquadFilter();
    body.type = 'peaking'; body.frequency.value = 220; body.gain.value = 4; body.Q.value = 0.8;
    body.connect(limit);
    const room = ctx.createConvolver(), wet = ctx.createGain();
    const n = Math.floor(ctx.sampleRate * 1.9), ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let lp = 0;
      for (let i = 0; i < n; i++) { lp += 0.35 * (Math.random() * 2 - 1 - lp); d[i] = lp * Math.exp((-5.5 * i) / n); }
    }
    room.buffer = ir; wet.gain.value = 0.28;
    body.connect(room); room.connect(wet); wet.connect(limit);
    this.bus = body;
  }

  buffer(midi, level) {
    const key = midi * 4 + level;
    let b = this.cache.get(key);
    if (!b) {
      const data = renderPluck(this.ctx.sampleRate, midiToFreq(midi), level / 3, key);
      b = this.ctx.createBuffer(1, data.length, this.ctx.sampleRate);
      b.copyToChannel(data, 0);
      this.cache.set(key, b);
    }
    return b;
  }

  warm(midi) { if (this.ctx) for (let l = 0; l < 4; l++) this.buffer(midi, l); }

  get asleep() { return !!this.ctx && this.ctx.state !== 'running' && performance.now() - this.asked > 600; }
  hush() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const v of this.voices.values()) { v.gain.gain.setTargetAtTime(0, t, 0.04); v.src.stop(t + 0.3); }
    this.voices.clear();
  }

  pluck(stringId, midi, velocity, pan) {
    // A paused context would hoard these notes and play them all at once on waking.
    if (!this.ctx || (this.ctx.state !== 'running' && performance.now() - this.asked > 300)) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const old = this.voices.get(stringId);              // one string, one sound: damp the last pluck
    if (old) { old.gain.gain.setTargetAtTime(0, t, 0.012); old.src.stop(t + 0.1); }
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = this.buffer(midi, Math.round(velocity * 3));
    gain.gain.value = 0.12 + 0.6 * velocity * velocity;
    src.connect(gain);
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner(); p.pan.value = pan; gain.connect(p); p.connect(this.bus);
    } else gain.connect(this.bus);
    src.start();
    const voice = { src, gain };
    this.voices.set(stringId, voice);
    src.onended = () => { gain.disconnect(); if (this.voices.get(stringId) === voice) this.voices.delete(stringId); };
  }
}
