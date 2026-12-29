import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Engine, midiOf, nameOf, noteIndex, crossing } from '../engine.js';

const W = 1180, H = 820, D = Math.hypot(W, H);
// A hand 200px tall whose thumb and index meet near (x, y). gap is in hand sizes.
function hand(x, y, gap) {
  const p = Array.from({ length: 21 }, () => ({ x, y: y + 60 }));
  p[0] = { x, y: y + 200 }; p[5] = { x: x - 40, y: y + 20 }; p[9] = { x: x - 10, y }; p[17] = { x: x + 50, y: y + 30 };
  p[4] = { x: x - gap * 100, y }; p[8] = { x: x + gap * 100, y };
  return p;
}
function rig() { const ev = []; const e = new Engine((type, d) => ev.push({ type, ...d })); e.resize(W, H); return { e, ev, of: k => ev.filter(x => x.type === k) }; }

test('24 notes of the reel scale, longer is lower', () => {
  assert.equal(nameOf(midiOf(0, 'hirajoshi')), 'C2');
  assert.deepEqual([0, 1, 2, 3, 4].map(i => nameOf(midiOf(i, 'hirajoshi')).slice(0, -1)), ['C', 'D', 'E♭', 'G', 'A♭']);
  assert.equal(new Set(Array.from({ length: 400 }, (_, i) => noteIndex(0.045 + i * 0.0017))).size, 24);
  assert.ok(noteIndex(0.1) > noteIndex(0.5));
});

test('pinch both hands, pull, let go: one string stays', () => {
  const { e, of } = rig(); let t = 0;
  for (let i = 0; i < 5; i++) e.update([hand(500, 400, 0.6), hand(640, 400, 0.6)], (t += 33));
  for (let i = 0; i < 15; i++) e.update([hand(500 - i * 15, 400, 0.08), hand(640 + i * 15, 400, 0.08)], (t += 33));
  assert.ok(e.draft);
  for (let i = 0; i < 20; i++) e.update([hand(290, 400, 0.6), hand(850, 400, 0.6)], (t += 33));
  assert.equal(e.strings.length, 1);
  assert.ok(Math.abs(e.lengthOf(e.strings[0]) - 560 / D) < 0.03);
  assert.equal(of('pluck').length, 0, 'opening the fingers must not pluck the new string');
});

test('one hand letting go late does not start a second string', () => {
  const { e } = rig(); let t = 0;
  for (let i = 0; i < 10; i++) e.update([hand(400 - i * 10, 400, 0.08), hand(700 + i * 10, 400, 0.08)], (t += 33));
  for (let i = 0; i < 10; i++) e.update([hand(310, 400, 0.6), hand(790, 400, 0.08)], (t += 33));
  for (let i = 0; i < 10; i++) e.update([hand(310, 400, 0.08), hand(790, 400, 0.08)], (t += 33));
  assert.equal(e.strings.length, 1);
});

test('a flick plays once, faster is louder, a resting finger is silent', () => {
  const run = step => {
    const { e, of } = rig(); let t = 1000;
    e.add({ x: 200, y: 400 }, { x: 900, y: 400 }, 0, true);
    for (let y = 250; y < 560; y += step) e.update([hand(500, y, 0.6)], (t += 33));
    return of('pluck').filter(p => p);
  };
  const slow = run(12), fast = run(60);
  assert.ok(slow.length >= 1 && fast.length >= 1);
  assert.ok(fast[0].velocity > slow[0].velocity + 0.15, `${fast[0].velocity} vs ${slow[0].velocity}`);
  const { e, of } = rig(); let t = 1000;
  e.add({ x: 200, y: 400 }, { x: 900, y: 400 }, 0, true);
  for (let i = 0; i < 200; i++) e.update([hand(500, 400 + Math.sin(i * 2.1) * 1.5, 0.6)], (t += 33));
  assert.equal(of('pluck').length, 0);
});

test('a pinched hand does not pluck, and a jump in tracking does not either', () => {
  const { e, of } = rig(); let t = 1000;
  e.add({ x: 200, y: 400 }, { x: 900, y: 400 }, 0, true);
  for (let y = 250; y < 560; y += 40) e.update([hand(550, y, 0.05)], (t += 33));
  assert.equal(of('pluck').length, 0);
  const r = rig(); r.e.add({ x: 200, y: 400 }, { x: 900, y: 400 }, 0, true);
  r.e.update([hand(500, 100, 0.6)], 1000); r.e.update([], 1033); r.e.update([hand(500, 600, 0.6)], 1400);
  assert.equal(r.of('pluck').length, 0);
});

test('a dropped frame while stretching does not lose the string', () => {
  const { e } = rig(); let t = 0;
  for (let i = 0; i < 6; i++) e.update([hand(450, 400, 0.08), hand(700, 400, 0.08)], (t += 33));
  e.update([hand(450, 400, 0.08)], (t += 33)); e.update([], (t += 33));
  e.update([hand(450, 400, 0.08), hand(700, 400, 0.08)], (t += 33));
  assert.ok(e.draft); assert.equal(e.strings.length, 0);
});

test('moving an end retunes; dropping it on the other end removes the string', () => {
  const { e } = rig(); let t = 1000;
  const s = e.add({ x: 200, y: 400 }, { x: 900, y: 400 }, 0, true), low = s.note;
  for (let x = 900; x >= 500; x -= 20) e.update([hand(x, 400, 0.05)], (t += 33));
  for (let i = 0; i < 3; i++) e.update([hand(500, 400, 0.6)], (t += 33));
  assert.ok(e.strings[0].note > low);
  t += 500; let x = e.strings[0].b.x;
  for (; x >= 205; x -= 20) e.update([hand(x, 400, 0.05)], (t += 33));
  for (let i = 0; i < 8; i++) e.update([hand(205, 400, 0.05)], (t += 33));
  for (let i = 0; i < 3; i++) e.update([hand(205, 400, 0.6)], (t += 33));
  assert.equal(e.strings.length, 0);
});

test('touch: two fingers stretch, one finger plays; mouse: drag stretches, hover plays', () => {
  const { e, of } = rig();
  e.down(1, { x: 500, y: 300 }, 0); e.down(2, { x: 560, y: 300 }, 60);
  e.move(1, { x: 300, y: 300 }, 200); e.move(2, { x: 800, y: 300 }, 200); e.up(1, 300); e.up(2, 310);
  assert.equal(e.strings.length, 1);
  e.down(3, { x: 550, y: 200 }, 900); e.move(3, { x: 550, y: 250 }, 916); e.move(3, { x: 550, y: 330 }, 932); e.up(3, 950);
  assert.equal(of('pluck').length, 1);
  e.down(9, { x: 200, y: 600 }, 2000, true); e.move(9, { x: 700, y: 600 }, 2100); e.up(9, 2200);
  assert.equal(e.strings.length, 2);
  e.move(9, { x: 450, y: 520 }, 2600); e.move(9, { x: 450, y: 640 }, 2616);
  assert.equal(of('pluck').length, 2);
});

test('turning the iPad keeps every string on its note', () => {
  const { e } = rig(); e.add({ x: 200, y: 400 }, { x: 900, y: 400 }, 0, true);
  const n = e.strings[0].note; e.resize(H, W); assert.equal(e.strings[0].note, n);
});

test('crossing maths', () => {
  assert.equal(crossing({ x: 5, y: -1 }, { x: 5, y: 1 }, { x: 0, y: 0 }, { x: 10, y: 0 }), 0.5);
  assert.equal(crossing({ x: 15, y: -1 }, { x: 15, y: 1 }, { x: 0, y: 0 }, { x: 10, y: 0 }), -1);
});


test('real hands, measured from photos: touching fingers pinch; loose, edge-on and open hands do not', () => {
  for (const [i, { pinched, points }] of JSON.parse(readFileSync(new URL('real-hands.json', import.meta.url))).entries()) {
    const { e, of } = rig(), pts = points.map(([x, y, z]) => ({ x, y, z }));
    for (let t = 0; t < 300; t += 33) e.update([pts], t);
    assert.equal(of('pinch').length > 0, pinched, `hand ${i} read ${e.hands[0].gap.toFixed(2)}`);
  }
});

test('one blurred frame neither starts nor ends a pinch', () => {
  const { e, of } = rig(); let t = 0;
  for (const g of [0.6, 0.6, 0.05, 0.6, 0.6]) e.update([hand(500, 400, g)], (t += 33));
  assert.equal(of('pinch').length, 0);
  for (const g of [0.05, 0.05, 0.05, 0.6, 0.05, 0.05]) e.update([hand(500, 400, g)], (t += 33));
  assert.equal(of('pinch').length, 1); assert.ok(e.hands[0].pinch);
});

test('a slow finger still plays, once', () => {
  const { e, of } = rig(); let t = 1000;
  e.add({ x: 200, y: 400 }, { x: 900, y: 400 }, 0, true);
  for (let y = 370; y < 430; y += 2) e.update([hand(500, y, 0.05).map((p, i) => (i === 4 ? { x: 380, y } : p))], (t += 33));
  assert.equal(of('pluck').length, 1);
});

test('going round the end of a string does not play it', () => {
  const { e, of } = rig();
  e.add({ x: 300, y: 400 }, { x: 700, y: 400 }, 0, true);
  e.down(1, { x: 640, y: 340 }, 1000);
  let t = 1000; for (const [x, y] of [[680, 340], [720, 345], [750, 380], [750, 420], [720, 460], [680, 460], [640, 460]]) e.move(1, { x, y }, (t += 16));
  assert.equal(of('pluck').length, 0);
});

const fistAt = (x, y) => { const p = hand(x, y, 0.6); for (const f of [8, 12, 16, 20]) { const k = { 8: 5, 12: 9, 16: 13, 20: 17 }[f]; p[k] = { x: x + (f - 14) * 6, y }; p[f] = { x: p[k].x, y: y + 45 }; } p[0] = { x, y: y + 200 }; return p; };

test('turning the screen, then touching or nudging an end, keeps the tuning sane', () => {
  const { e } = rig(); e.harp(0); const notes = e.strings.map(s => s.note);
  e.resize(H, W); assert.deepEqual(e.strings.map(s => s.note), notes);
  const s = e.strings[0]; e.down(1, { ...s.b }, 1000); e.up(1, 1100);
  assert.deepEqual(e.strings.map(q => q.note), notes);
  e.down(1, { ...s.b }, 2000); e.move(1, { x: s.b.x - 12, y: s.b.y }, 2050); e.up(1, 2100);
  assert.ok(Math.abs(s.note - notes[0]) <= 1);
});

test('the starter harp is eight consecutive notes in either orientation and in every scale', () => {
  for (const scale of ['hirajoshi', 'bhupali', 'blues', 'bhairav', 'major']) for (const [w, h] of [[W, H], [H, W], [390, 760]]) {
    const { e } = rig(); e.resize(w, h); e.setScale(scale); e.harp(0);
    const n = e.strings.map(s => s.note); assert.deepEqual(n, n.map((_, i) => n[0] + i));
    for (const s of e.strings) assert.ok(s.a.x >= 0 && s.b.x <= w);
  }
});

test('undo brings back a cleared layout, a replaced harp and a moved end', () => {
  const { e } = rig(); e.add({ x: 200, y: 300 }, { x: 700, y: 300 }, 0); const was = JSON.stringify(e.snapshot());
  e.harp(0); e.undo(0); assert.equal(JSON.stringify(e.snapshot()), was);
  e.clear(); e.undo(0); assert.equal(JSON.stringify(e.snapshot()), was);
  e.down(1, { x: 700, y: 300 }, 0); e.move(1, { x: 500, y: 300 }, 50); e.up(1, 90); assert.notEqual(JSON.stringify(e.snapshot()), was);
  e.undo(0); assert.equal(JSON.stringify(e.snapshot()), was);
});

test('a 17th string is refused, not swapped for the oldest', () => {
  const { e, of } = rig(); for (let i = 0; i < 17; i++) e.add({ x: 200, y: 50 + i * 40 }, { x: 700, y: 50 + i * 40 }, 0);
  assert.equal(e.strings.length, 16); assert.equal(e.strings[0].id, 1); assert.equal(of('full').length, 1);
});

test('dropping an end in the bin removes the string', () => {
  const { e } = rig(); e.add({ x: 200, y: 300 }, { x: 700, y: 300 }, 0);
  e.down(1, { x: 700, y: 300 }, 0); e.move(1, { x: e.bin.x, y: e.bin.y }, 90); e.up(1, 120);
  assert.equal(e.strings.length, 0);
});

test('a fist hushes once, and never counts as a pinch or a flick', () => {
  const { e, of } = rig(); let t = 1000; e.add({ x: 200, y: 430 }, { x: 900, y: 430 }, 0, true);
  for (let i = 0; i < 20; i++) e.update([fistAt(500, 300 + i * 15)], (t += 33));
  assert.equal(of('hush').length, 1); assert.equal(of('pinch').length, 0); assert.equal(of('pluck').length, 0);
  const real = JSON.parse(readFileSync(new URL('real-hands.json', import.meta.url)));
  for (const { points } of real) { const q = rig(); for (let k = 0; k < 600; k += 33) q.e.update([points.map(([x, y, z]) => ({ x, y, z }))], k); assert.equal(q.of('hush').length, 0); }
});

test('locked: hands play but cannot add or move strings', () => {
  const { e, of } = rig(); e.locked = true; let t = 1000; e.add({ x: 200, y: 400 }, { x: 900, y: 400 }, 0, true);
  for (let i = 0; i < 10; i++) e.update([hand(200 + i * 10, 400, 0.05), hand(900 - i * 10, 400, 0.05)], (t += 33));
  for (let i = 0; i < 9; i++) e.update([hand(290, 400, 0.6)], (t += 33));
  assert.equal(e.strings.length, 1); assert.equal(e.strings[0].a.x, 200);
  for (let y = 300; y < 520; y += 30) e.update([hand(400, y, 0.6)], (t += 33));
  assert.ok(of('pluck').length >= 1);
});

test('losing the camera mid-stretch leaves nothing stuck', () => {
  const { e } = rig(); let t = 0;
  for (let i = 0; i < 6; i++) e.update([hand(450, 400, 0.05), hand(700, 400, 0.05)], (t += 33));
  assert.ok(e.draft); e.dropHands(); assert.equal(e.draft, null); assert.equal(e.hands.length, 0);
});
