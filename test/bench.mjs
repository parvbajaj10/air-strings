// Accuracy benchmark: a simulated 3D hand with camera noise, dropped frames and tilt plays the
// instrument thousands of times, and we count what the rules got right.
// node test/bench.mjs [path to engine.js]
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const mod = await import(process.argv[2] ? pathToFileURL(resolve(process.argv[2])).href : '../engine.js');
const { Engine, noteIndex } = mod;
const W = 1194, H = 834, D = Math.hypot(W, H);

let seed = 1;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(6.2832 * rnd());
const between = (a, b) => a + (b - a) * rnd();

// Hand units: wrist to middle knuckle is 1. y is up the screen, z towards the camera is negative.
const OPEN = [[0,0,0],[.25,-.15,-.04],[.45,-.35,-.06],[.6,-.55,-.08],[.7,-.72,-.1],[.25,-.95,0],[.3,-1.3,-.03],[.32,-1.5,-.05],[.33,-1.7,-.07],
  [.03,-1,0],[.03,-1.42,-.03],[.03,-1.66,-.05],[.03,-1.85,-.07],[-.17,-.93,0],[-.2,-1.32,-.03],[-.21,-1.54,-.05],[-.22,-1.72,-.07],[-.35,-.8,0],[-.42,-1.08,-.03],[-.45,-1.22,-.05],[-.48,-1.35,-.07]];
function pose(gap) {                                    // thumb and index tips brought to `gap` hand units apart
  const p = OPEN.map(v => [...v]), full = Math.hypot(.37, .98, .03), k = Math.max(0, 1 - gap / full);
  const mid = [.45, -1.1, -.35], dir = [.25, .9, .1], n = Math.hypot(...dir);
  if (k > 0) { for (let i = 0; i < 3; i++) { p[4][i] = mid[i] + dir[i] / n * gap / 2; p[8][i] = mid[i] - dir[i] / n * gap / 2;
    p[3][i] = (p[2][i] + p[4][i]) / 2 + (i === 0 ? .1 : 0); p[7][i] = (p[6][i] * .45 + p[8][i] * .55); } }
  return p;
}
function view(p, { x, y, size, yaw = 0, pitch = 0, roll = 0, anchor = 8, mirror = 1 }, speed = 0) {
  const rot = p.map(([a, b, c]) => {
    a *= mirror;
    let q = [a * Math.cos(yaw) + c * Math.sin(yaw), b, -a * Math.sin(yaw) + c * Math.cos(yaw)];
    q = [q[0], q[1] * Math.cos(pitch) - q[2] * Math.sin(pitch), q[1] * Math.sin(pitch) + q[2] * Math.cos(pitch)];
    return [q[0] * Math.cos(roll) - q[1] * Math.sin(roll), q[0] * Math.sin(roll) + q[1] * Math.cos(roll), q[2]];
  });
  const o = anchor === 'pinch' ? rot[4].map((v, i) => (v + rot[8][i]) / 2) : rot[anchor];
  const j = D * (0.0012 + 0.0025 * Math.min(speed, 3)), whole = [gauss() * j, gauss() * j];
  const pts = rot.map(q => ({ x: x + (q[0] - o[0]) * size + whole[0] + gauss() * j * .7, y: y + (q[1] - o[1]) * size + whole[1] + gauss() * j * .7 }));
  // The tracker's depth is squashed and leans one way per hand, as measured on real photos.
  p.lean ??= OPEN.map(() => gauss() * .06);
  pts.forEach((q, i) => { q.z = (rot[i][2] * .6 + p.lean[i] + gauss() * .015) * size; });
  return pts;
}
const seenAt = v => rnd() > 0.004 + 0.05 * Math.max(0, Math.min(v, 4) - 1);   // fast hands blur and get missed

function rig() { const ev = []; const e = new Engine((type, d) => ev.push({ type, ...d })); e.resize(W, H); return { e, count: k => ev.filter(x => x.type === k).length, ev }; }
const tilt = () => ({ yaw: between(-.5, .5), pitch: between(-.4, .4), roll: between(-.4, .4) });
const ease = u => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * u * (10 - 15 * u + 6 * u * u));

function flicks(fps, vmin, vmax, trials) {              // one stroke through one string: exactly one note wanted
  let hit = 0, late = 0, single = 0;
  for (let k = 0; k < trials; k++) {
    const { e, ev } = rig(), dt = 1000 / fps, size = between(90, 170), t0 = 2000 + rnd() * dt;
    e.add({ x: 250, y: 420 }, { x: 950, y: 400 }, 0, true);
    const v = between(vmin, vmax), run = between(.12, .3) * D, T = 1000 * 1.875 * run / D / v, look = tilt();   // v is the peak speed
    const off = between(.35, .65), dir = rnd() < .5 ? 1 : -1, x = between(400, 800), ys = 410 - dir * run * off, p = pose(between(.6, .95));
    const cross = (() => { let a = 0, b = 1; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; ease(m) < off ? a = m : b = m; } return t0 + a * T; })();
    for (let t = 1500 + rnd() * dt; t < t0 + T + 500; t += dt) {
      const u = (t - t0) / T, sp = u > 0 && u < 1 ? 30 * u * u * (1 - u) ** 2 / 1.875 * v : 0;
      e.now = t; e.update(seenAt(sp) ? [view(p, { x, y: ys + dir * run * ease(u), size, ...look }, sp)] : [], t);
      for (const q of ev) q.at_t ??= t;
    }
    // Only the index should be counted: other fingers cross the string at their own times.
    const mine = ev.filter(q => q.type === 'pluck' && Math.abs(q.at_t - cross) < Math.max(90, 2.5 * dt + .12 / v * 1000 * .25));
    if (ev.filter(q => q.type === 'pluck').length === 1) single++;
    if (mine.length) { hit++; late += mine[0].at_t - cross; }
  }
  return { hit: hit / trials, single: single / trials };
}
function indexOnly(fps, vmin, vmax, trials) {           // pointing hand (other fingers curled): count every note
  let one = 0, none = 0, many = 0, late = 0;
  for (let k = 0; k < trials; k++) {
    const { e, count, ev } = rig(), dt = 1000 / fps, size = between(90, 170), t0 = 2000;
    e.add({ x: 250, y: 420 }, { x: 950, y: 400 }, 0, true);
    const v = between(vmin, vmax), run = between(.12, .3) * D, T = 1000 * 1.875 * run / D / v, look = tilt();
    const dir = rnd() < .5 ? 1 : -1, x = between(400, 800), ys = 410 - dir * run / 2, p = OPEN.map(q => [...q]);
    for (const f of [12, 16, 20]) { p[f] = [p[f - 3][0], p[f - 3][1] + .15, -.25]; p[f - 1] = [p[f - 3][0], p[f - 3][1] - .1, -.35]; p[f - 2] = [p[f - 3][0], p[f - 3][1] - .3, -.2]; }
    p[4] = [.1, -.75, -.4];
    for (let t = 1500 + rnd() * dt; t < t0 + T + 500; t += dt) {
      const u = (t - t0) / T, sp = u > 0 && u < 1 ? 30 * u * u * (1 - u) ** 2 / 1.875 * v : 0;
      e.update(seenAt(sp) ? [view(p, { x, y: ys + dir * run * ease(u), size, ...look }, sp)] : [], t);
      for (const q of ev) q.at_t ??= t;
    }
    const n = count('pluck'); if (n) late += ev.find(q => q.type === 'pluck').at_t - (t0 + T / 2); n === 1 ? one++ : n ? many++ : none++;
  }
  return { one: one / trials, none: none / trials, many: many / trials, late: late / (trials - none || 1) };
}
function resting(fps, seconds) {                        // fingertip held on a string with natural sway: silence wanted
  const { e, count } = rig(), dt = 1000 / fps; let t = 0;
  e.add({ x: 250, y: 420 }, { x: 950, y: 400 }, -9999, true);
  const p = pose(.8);
  for (; t < seconds * 1000; t += dt) e.update(seenAt(0) ? [view(p, { x: 600, y: 410 + 4 * Math.sin(t / 900) + 2 * Math.sin(t / 310), size: 130, yaw: .2 })] : [], t);
  return { perMinute: count('pluck') / (seconds / 60) };
}
function tremolo(fps, hz, trials) {                     // quick back and forth: every pass should sound
  let got = 0, want = 0;
  for (let k = 0; k < trials; k++) {
    const { e, ev } = rig(), dt = 1000 / fps, amp = .05 * D, p = pose(.8); let start = 1000;
    e.add({ x: 250, y: 420 }, { x: 950, y: 400 }, 0, true);
    const ph = rnd();
    for (let t = 500 + ph * dt; t < start + 3000; t += dt) {
      const y = t < start ? -amp : amp * Math.sin(2 * Math.PI * hz * (t - start) / 1000 - Math.PI / 2), sp = t < start ? 0 : 2 * Math.PI * hz * .05;
      e.update(seenAt(sp) ? [view(p, { x: 600, y: 410 + y, size: 130 }, sp)] : [], t);
    }
    got += Math.min(ev.filter(q => q.type === 'pluck').length, 6 * hz); want += 6 * hz;
  }
  return { played: got / want };
}
function strum(fps, v, trials) {                        // one sweep over eight strings: all eight wanted
  let got = 0;
  for (let k = 0; k < trials; k++) {
    const { e, ev } = rig(), dt = 1000 / fps, p = pose(.8), look = tilt();
    for (let i = 0; i < 8; i++) e.add({ x: 250, y: 200 + i * 60 }, { x: 950, y: 190 + i * 60 }, 0, true);
    const T = 640 / D / v * 1000;
    for (let t = 1000 + rnd() * dt; t < 1700 + T; t += dt) {
      const u = Math.max(0, Math.min(1, (t - 1400) / T)), sp = u > 0 && u < 1 ? v : 0;
      e.update(seenAt(sp) ? [view(p, { x: 600, y: 110 + 640 * u, size: 120, ...look }, sp)] : [], t);
    }
    got += new Set(ev.filter(q => q.type === 'pluck').map(q => q.s.id)).size;
  }
  return { strings: got / trials / 8 };
}
function stretch(fps, trials) {                         // pinch, pull, let go: one string, right note, silent release
  let ok = 0, note = 0, stray = 0;
  for (let k = 0; k < trials; k++) {
    const { e, ev } = rig(), dt = 1000 / fps, size = between(90, 170), len = between(.12, .6) * D, a = between(-.35, .35);
    const l1 = { ...tilt(), lean: OPEN.map(() => gauss() * .06) }, l2 = { ...tilt(), lean: OPEN.map(() => gauss() * .06) }, rest = between(.6, .95), held = between(.02, .14); let t = 0;
    const L = u => between(-1, 1) * 0 + 70 + (len - 70) * ease(u);
    for (t = rnd() * dt; t < 3400; t += dt) {
      const close = Math.min(1, Math.max(0, (t - 400) / 160)), openA = Math.max(0, Math.min(1, (t - 2300) / 180)), openB = Math.max(0, Math.min(1, (t - 2300 - 70) / 180));
      const g = o => rest + (held - rest) * close * (1 - o), d = L((t - 700) / 1200) / 2, sp = t > 700 && t < 1900 ? .3 : 0;
      const h = [[-1, l1, openA], [1, l2, openB]].map(([s, l, o]) => view(Object.assign(pose(g(o)), { lean: l.lean }), { x: 597 + s * d * Math.cos(a), y: 420 + s * d * Math.sin(a), size, anchor: 'pinch', mirror: -s, ...l }, sp));
      e.update(h.filter(() => seenAt(sp)), t);
    }
    const made = ev.filter(q => q.type === 'string');
    if (made.length === 1 && e.strings.length === 1) { ok++; if (Math.abs(e.strings[0].note - noteIndex(len / D)) <= 1) note++; }
    stray += ev.filter(q => q.type === 'pluck').length;
  }
  return { made: ok / trials, rightNote: note / trials, strayPlucks: stray / trials };
}
function falsePinch(fps, trials) {                      // a relaxed hand turning about, tips apart: no pinch wanted
  let bad = 0;
  for (let k = 0; k < trials; k++) {
    const { e, count } = rig(), dt = 1000 / fps, p = pose(between(.45, .9)), a = between(0, 6), b = between(0, 6);
    for (let t = 0; t < 4000; t += dt) e.update(seenAt(0) ? [view(p, { x: 600, y: 400, size: 130, yaw: 1.1 * Math.sin(t / 700 + a), pitch: 1.1 * Math.sin(t / 900 + b), roll: .4 * Math.sin(t / 800) })] : [], t);
    if (count('pinch')) bad++;
  }
  return { handsThatPinched: bad / trials };
}
const n = 400, pc = v => (100 * v).toFixed(1).padStart(5) + '%';
for (const fps of [60, 30, 20]) {
  seed = 7;
  const row = (k, v) => console.log(`${fps} fps  ${k.padEnd(34)} ${v}`);
  for (const [name, a, b] of [['slow flick', .08, .3], ['normal flick', .3, 1.5], ['hard flick', 1.5, 4]]) {
    const r = indexOnly(fps, a, b, n), f = flicks(fps, a, b, n);
    row(name, `one note ${pc(r.one)}  missed ${pc(r.none)}  double ${pc(r.many)}  delay ${r.late.toFixed(0)} ms  open hand plays once ${pc(f.single)}`);
  }
  row('resting finger', `false notes ${resting(fps, 600).perMinute.toFixed(1)} a minute`);
  row('tremolo 3 / 5 a second', `${pc(tremolo(fps, 3, 60).played)} ${pc(tremolo(fps, 5, 60).played)}`);
  row('strum 8 strings, 1.0 / 2.5', `${pc(strum(fps, 1, 200).strings)} ${pc(strum(fps, 2.5, 200).strings)}`);
  const s = stretch(fps, n); row('stretch a string', `made ${pc(s.made)}  right note ${pc(s.rightNote)}  stray notes ${s.strayPlucks.toFixed(2)}`);
  row('relaxed hand turning', `false pinch ${pc(falsePinch(fps, 200).handsThatPinched)}`);
}
