import test from 'node:test';
import assert from 'node:assert/strict';
import { midiOf } from '../engine.js';
import { renderPluck, midiToFreq } from '../sound.js';

// Energy at f, refined by scanning a few cents either side.
function centsOff(d, sr, f) {
  const from = Math.floor(sr * 0.05), n = Math.floor(sr * 0.9);
  let best = -1, at = 0;
  for (let c = -40; c <= 40; c += 1) {
    const w = (2 * Math.PI * f * 2 ** (c / 1200)) / sr; let re = 0, im = 0;
    for (let i = 0; i < n; i++) { const v = d[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)); re += v * Math.cos(w * i); im += v * Math.sin(w * i); }
    const m = re * re + im * im; if (m > best) { best = m; at = c; }
  }
  return at;
}
test('every note of the reel scale is in tune, stable and rings', () => {
  const worst = [];
  for (const sr of [44100, 48000]) for (let i = 0; i < 24; i += sr === 48000 ? 1 : 6) for (const b of [0, 1]) {
    const f = midiToFreq(midiOf(i, 'hirajoshi')), d = renderPluck(sr, f, b, i + 1);
    let peak = 0; for (const v of d) { assert.ok(Number.isFinite(v)); peak = Math.max(peak, Math.abs(v)); }
    assert.ok(peak <= 0.91 && peak > 0.3, `peak ${peak}`);
    let late = 0; for (let k = Math.floor(sr * 0.5); k < sr * 0.6; k++) late = Math.max(late, Math.abs(d[k]));
    assert.ok(late > 0.01, `note ${i} dies too soon (${late})`);
    worst.push(Math.abs(centsOff(d, sr, f)));
  }
  assert.ok(Math.max(...worst) <= 5, 'worst cents off: ' + Math.max(...worst));
  console.log('worst tuning error, cents:', Math.max(...worst));
});
