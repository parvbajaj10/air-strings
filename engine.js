// The instrument's rules, with no camera, screen or sound in here so they can be tested alone.
// Positions are stage pixels. Speeds and lengths are measured in stage diagonals, so an iPad
// and a laptop behave the same.

export const SCALES = {
  hirajoshi: { name: 'Hirajoshi', root: 36, steps: [0, 2, 3, 7, 8] },          // C D Eb G Ab, as in the reel
  bhupali:   { name: 'Bhupali (major)', root: 36, steps: [0, 2, 4, 7, 9] },
  blues:     { name: 'Minor pentatonic', root: 36, steps: [0, 3, 5, 7, 10] },
  bhairav:   { name: 'Bhairav', root: 48, steps: [0, 1, 4, 5, 7, 8, 11] },
  major:     { name: 'Full major', root: 48, steps: [0, 2, 4, 5, 7, 9, 11] },
};
export const NOTES = 24, MAX_STRINGS = 16;
const SHORT = 0.045, LONG = 0.7;                        // string lengths that give the top and bottom note
const NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
// Thumb to index gap in hand sizes, depth included. In real photos touching fingers read 0.15 to 0.25,
// and an edge-on hand whose fingers only look joined reads 0.33 or more.
const PINCH_ON = 0.28, PINCH_OFF = 0.42, FLAT_ON = 0.3, FLAT_OFF = 0.42;
const HOLD_MS = 30;                                     // a pinch or a release must last this long to count
const LOST_MS = 260, REST_MS = 200, REPEAT_MS = 70;
const SURE = 0.25, JUMP = 0.33;                         // faster than SURE plays the moment it crosses
const BAND = 0.0055, LINGER_MS = 1000;                  // slower must come clearly out of the other side, in time

export const noteIndex = len => {
  const k = (len - SHORT) / (LONG - SHORT);
  return NOTES - 1 - Math.max(0, Math.min(NOTES - 1, Math.floor(k * NOTES)));
};
// The string length, in diagonals, that sits in the middle of a note.
export const lengthFor = i => SHORT + (LONG - SHORT) * (NOTES - 1 - i + 0.5) / NOTES;
export const midiOf = (i, scale) => {
  const { root, steps } = SCALES[scale];
  return root + 12 * Math.floor(i / steps.length) + steps[i % steps.length];
};
export const nameOf = midi => NAMES[midi % 12] + (Math.floor(midi / 12) - 1);

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const deep = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

// Where p0->p1 crosses a->b, as a fraction along a->b, or -1.
export function crossing(p0, p1, a, b) {
  const rx = p1.x - p0.x, ry = p1.y - p0.y, sx = b.x - a.x, sy = b.y - a.y;
  const d = rx * sy - ry * sx;
  if (Math.abs(d) < 1e-9) return -1;
  const t = ((a.x - p0.x) * sy - (a.y - p0.y) * sx) / d;
  const u = ((a.x - p0.x) * ry - (a.y - p0.y) * rx) / d;
  return t > 0 && t <= 1 && u >= 0 && u <= 1 ? u : -1;
}

// One Euro filter: steadies a still hand, stays out of the way of a fast one.
class Steady {
  constructor() { this.t = null; }
  next(p, t, unit) {
    if (this.t === null || t <= this.t) { this.t = t; this.vx = this.vy = 0; return (this.p = { x: p.x, y: p.y }); }
    const dt = (t - this.t) / 1000, mix = hz => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
    const d = mix(1.5);
    this.vx += d * ((p.x - this.p.x) / unit / dt - this.vx);
    this.vy += d * ((p.y - this.p.y) / unit / dt - this.vy);
    const a = mix(3 + 14 * Math.hypot(this.vx, this.vy));
    this.t = t;
    return (this.p = { x: this.p.x + a * (p.x - this.p.x), y: this.p.y + a * (p.y - this.p.y) });
  }
}

export class Engine {
  constructor(emit = () => {}) {
    this.emit = emit; this.strings = []; this.hands = []; this.pointers = new Map();
    this.draft = null; this.scale = 'hirajoshi'; this.w = 1; this.h = 1; this.diag = 1; this.ids = 0;
    this.locked = false; this.past = [];
    this.pinchEase = 1;                                  // above 1, looser pinches count
    this.beat = 33; this.lastT = null;                  // usual time between camera frames
  }

  resize(w, h) {                                        // turning the iPad moves strings but keeps their notes
    const fx = w / this.w, fy = h / this.h;
    if (this.strings.length) for (const s of this.strings) for (const e of [s.a, s.b]) { e.x *= fx; e.y *= fy; }
    this.w = w; this.h = h; this.diag = Math.hypot(w, h);
    for (const s of this.strings) { s.k = s.eff / (this.lengthOf(s) || 1); s.side.clear(); }
  }

  lengthOf(s) { return dist(s.a, s.b) / this.diag; }
  noteFor(s) { return noteIndex(this.lengthOf(s) * (s.k || 1)); }
  retune(s) { s.eff = this.lengthOf(s) * s.k; s.note = noteIndex(s.eff); }
  get bin() { return { x: this.w / 2, y: this.h - 185, r: 58 }; }
  get holding() { return [...this.hands, ...this.pointers.values()].some(o => o.grab); }
  midi(s) { return midiOf(s.note, this.scale); }
  setScale(k) { this.scale = k; }

  // `eff` is the length the note goes by. It differs from the drawn length only after the screen turns
  // or when a harp is squeezed to fit, so a string always keeps its note until someone moves it.
  add(a, b, t, quiet, eff) {
    const len = dist(a, b) / this.diag;
    if (len < SHORT) return null;
    if (this.strings.length >= MAX_STRINGS) { this.emit('full', {}); return null; }
    if (!quiet) this.mark();
    const s = { id: ++this.ids, a: { ...a }, b: { ...b }, eff: eff || len, k: (eff || len) / len, born: t, last: new Map(), side: new Map() };
    s.note = noteIndex(s.eff);
    this.strings.push(s);
    this.emit('string', { s, px: Math.round(len * this.diag), quiet });
    return s;
  }
  remove(s) { const i = this.strings.indexOf(s); if (i >= 0) { this.strings.splice(i, 1); this.emit('gone', { s }); } }
  clear() { if (this.strings.length) this.mark(); this.strings = []; this.letGo(); }
  harp(t, count = 8) {                                  // consecutive notes, the same ones whichever way the screen is turned
    if (this.strings.length) this.mark();
    this.strings = []; this.letGo();
    const first = SCALES[this.scale].steps.length === 5 ? 5 : 0, top = this.h * 0.3, bottom = this.h * 0.74;
    for (let i = 0; i < count; i++) {
      const eff = lengthFor(first + i), half = Math.min(eff * this.diag, this.w * (0.96 - 0.05 * i)) / 2;
      const y = bottom + ((top - bottom) * i) / (count - 1), lift = Math.min(14, half * 0.05);
      this.add({ x: this.w / 2 - half, y: y + lift }, { x: this.w / 2 + half, y: y - lift }, t, true, eff);
    }
  }

  // ---- saving and undoing: positions as fractions of the stage, so they survive a turn or a reload ----
  snapshot() { return this.strings.map(s => ({ id: s.id, eff: s.eff, p: [s.a.x / this.w, s.a.y / this.h, s.b.x / this.w, s.b.y / this.h] })); }
  restore(list, t) {
    this.strings = []; this.letGo();
    for (const o of list) {
      if (!(o?.p?.length === 4 && o.p.every(Number.isFinite) && o.eff > 0)) continue;
      const s = this.add({ x: o.p[0] * this.w, y: o.p[1] * this.h }, { x: o.p[2] * this.w, y: o.p[3] * this.h }, t, true, o.eff);
      if (s && o.id) { s.id = o.id; this.ids = Math.max(this.ids, o.id); }
    }
  }
  mark() { this.past.push(this.snapshot()); if (this.past.length > 40) this.past.shift(); }
  undo(t) { const was = this.past.pop(); if (was) this.restore(was, t); return !!was; }
  letGo() {                                             // whatever is being held is no longer there to hold
    this.draft = null;
    for (const h of this.hands) { if (h.pinch) h.role = 'done'; h.grab = null; }
    for (const p of this.pointers.values()) p.grab = null;
  }
  dropHands() { this.hands = []; this.lastT = null; if (this.draft?.from) this.draft = null; }

  endNear(p, r) {
    let best = null, d = r;
    for (const s of this.strings) for (const end of ['a', 'b']) {
      const k = dist(p, s[end]);
      if (k < d) { d = k; best = { s, end }; }
    }
    return best;
  }
  hold(grab, p) {                                       // pick an end up where it is, without it jumping to the fingers
    this.mark();
    const e = grab.s[grab.end];
    return { ...grab, dx: e.x - p.x, dy: e.y - p.y, from: { ...e }, moved: false };
  }
  drag(grab, p) {
    const e = { x: p.x + grab.dx, y: p.y + grab.dy };
    if (!grab.moved && dist(e, grab.from) < 8) return;  // a touch or a tremble must not retune it
    grab.moved = true; grab.s[grab.end] = e; this.retune(grab.s); grab.s.side.clear();
  }
  drop(grab, t) {
    if (!this.strings.includes(grab.s)) return;
    if (!grab.moved) { this.past.pop(); return; }
    const e = grab.s[grab.end], bin = this.bin;
    if (this.lengthOf(grab.s) < SHORT || (dist(e, bin) < bin.r && dist(e, grab.from) > 40)) this.remove(grab.s);
    else { grab.s.born = t; this.emit('tuned', { s: grab.s }); }
  }

  // One fingertip moved p0 -> p1. `hand` groups fingers, so four fingers in one stroke play a string once.
  sweep(p0, p1, dt, t, who, { hand = who, mute = false, fastest = 0 } = {}) {
    const move = dist(p0, p1) / this.diag, now = dt > 0 ? move / (dt / 1000) : 0, speed = Math.max(now, fastest);
    for (const s of this.strings) {
      const sx = s.b.x - s.a.x, sy = s.b.y - s.a.y, len = Math.hypot(sx, sy) || 1;
      const off = ((p1.x - s.a.x) * sy - (p1.y - s.a.y) * sx) / len / this.diag;
      const along = ((p1.x - s.a.x) * sx + (p1.y - s.a.y) * sy) / (len * len);
      const was = s.side.get(who), side = off > 0 ? 1 : -1, clear = Math.abs(off) > BAND;
      let at = -1;
      if (now >= SURE && move <= JUMP && (!was || was.side !== side)) at = crossing(p0, p1, s.a, s.b);
      if (at < 0 && clear && was && was.side !== side && t - was.t < LINGER_MS && along >= 0 && along <= 1 && move <= JUMP) at = along;
      if (clear || at >= 0) s.side.set(who, { side, t });
      if (at < 0 || mute || t - s.born < REST_MS) continue;
      const last = s.last.get(hand);
      if (last && last.who === who && t - last.t < REPEAT_MS) continue;
      if (last && last.who !== who && last.side === side && t - last.t < Math.min(400, Math.max(90, 90 / Math.max(speed, 0.01)))) continue;
      s.last.set(hand, { who, side, t });
      const velocity = Math.min(1, 0.22 + 0.78 * Math.pow(Math.min(1, speed / 2.2), 0.7));
      this.emit('pluck', { s, at, velocity, px: Math.round(speed * this.diag) });
    }
  }
  forget(who) { for (const s of this.strings) s.side.delete(who); }

  // ---- hands: an array of hands, each 21 points in stage pixels ----
  update(raw, t) {
    if (this.lastT !== null) this.beat += 0.15 * (Math.min(400, t - this.lastT) - this.beat);
    this.lastT = t;
    const free = new Set(this.hands), fresh = [];
    const pairs = [];
    raw.forEach((pts, i) => {
      const c = { x: (pts[0].x + pts[5].x + pts[17].x) / 3, y: (pts[0].y + pts[5].y + pts[17].y) / 3 };
      fresh[i] = { pts, c };
      for (const h of this.hands) pairs.push({ i, h, d: dist(c, h.c) / this.diag });
    });
    pairs.sort((a, b) => a.d - b.d);
    const taken = new Map();
    for (const { i, h, d } of pairs) if (d < 0.25 && !taken.has(i) && free.has(h)) { taken.set(i, h); free.delete(h); }

    fresh.forEach(({ pts, c }, i) => {
      let h = taken.get(i);
      if (!h) {
        h = { id: ++this.ids, tips: {}, pinch: false, since: null, fist: null, hushed: false, role: null, open: -1e9, seen: t };
        this.hands.push(h); this.emit('hand', { h });
      }
      this.track(h, pts, c, t);
    });
    for (const h of free) {
      h.visible = false;
      if (t - h.seen > Math.max(LOST_MS, 2.5 * this.beat)) { this.release(h, t); this.hands.splice(this.hands.indexOf(h), 1); this.emit('lost', { h }); }
    }

    const ready = this.locked ? [] : this.hands.filter(h => h.pinch && !h.role && h.visible);
    if (!this.draft && ready.length >= 2) {
      const [a, b] = ready;
      a.role = b.role = 'stretch';
      this.draft = { from: a, to: b, a: a.at, b: b.at };
      this.emit('stretch', {});
    }
    if (this.draft?.from) { this.draft.a = this.draft.from.at; this.draft.b = this.draft.to.at; }
  }

  track(h, pts, c, t) {
    const gap = t - h.seen, stale = gap > Math.max(130, 2.2 * this.beat);
    h.pts = pts; h.c = c; h.seen = t; h.visible = true;
    const span = d => d(pts[4], pts[8]) / Math.max(d(pts[0], pts[9]), 1.3 * d(pts[5], pts[17]), 1);
    const flat = span(dist);
    h.gap = span(deep);
    const mid = { x: (pts[4].x + pts[8].x) / 2, y: (pts[4].y + pts[8].y) / 2 };

    // A fist, all four fingertips tucked in to their knuckles, hushes every string.
    const size = Math.max(deep(pts[0], pts[9]), 1);
    const fist = [8, 12, 16, 20].every(f => deep(pts[f], pts[f - 3]) < 0.6 * size && dist(pts[f], pts[0]) < 1.05 * dist(pts[f - 3], pts[0]));
    if (!fist || h.pinch) h.fist = null; else h.fist ??= t;
    if (h.fist !== null && !h.hushed && t - h.fist > 220) { h.hushed = true; this.emit('hush', { h }); }
    if (!fist) h.hushed = false;

    const k = this.pinchEase, wants = h.pinch ? !(h.gap > PINCH_OFF * k || flat > FLAT_OFF * k) : !fist && h.gap < PINCH_ON * k && flat < FLAT_ON * k;
    if (wants === h.pinch) h.since = null; else h.since ??= t;
    const held = h.since !== null && t - h.since >= HOLD_MS;
    if (h.pinch && held) this.release(h, t);
    else if (!h.pinch && held) {
      h.pinch = true; h.since = null; h.steady = new Steady(); h.at = h.steady.next(mid, t, this.diag);
      const grab = !this.locked && this.endNear(h.at, Math.max(34, this.diag * 0.04));
      if (grab && !this.hands.some(o => o.grab?.s === grab.s && o.grab.end === grab.end)) { h.role = 'end'; h.grab = this.hold(grab, h.at); }
      this.emit('pinch', { h, grab: h.grab });
    } else if (h.pinch && wants) {                      // while the fingers are opening, the end stays put
      h.at = h.steady.next(mid, t, this.diag);
      if (h.role === 'end' && h.grab) this.drag(h.grab, h.at);
    }

    for (const f of [8, 12, 16, 20]) {
      // The index always plays. The others only when held out, so a curled hand stays quiet.
      const out = f === 8 || dist(pts[f], pts[0]) > 1.08 * dist(pts[f - 2], pts[0]);
      const tip = (h.tips[f] ??= { f: new Steady(), fast: 0 }), who = h.id * 100 + f;
      if (stale) { tip.f = new Steady(); tip.fast = 0; this.forget(who); }
      const was = stale ? null : tip.p;
      tip.p = tip.f.next(pts[f], t, this.diag);
      const from = was || tip.p, v = was && gap > 0 ? dist(from, tip.p) / this.diag / (gap / 1000) : 0;
      tip.fast = Math.max(v, tip.fast * Math.exp(-gap / 60));
      this.sweep(from, tip.p, was ? gap : 0, t, who, { hand: h.id, fastest: tip.fast, mute: !out || fist || h.pinch || wants || t - h.open <= REST_MS });
    }
  }

  release(h, t) {
    if (!h.pinch) return;
    h.pinch = false; h.open = t;
    if (h.role === 'end' && h.grab) this.drop(h.grab, t);
    if (h.role === 'stretch' && this.draft) {
      const { from, to, a, b } = this.draft;
      this.draft = null;
      (from === h ? to : from).role = 'done';           // the other hand must let go before it can start again
      if (dist(a, b) / this.diag < SHORT) this.emit('short', {}); else this.add(a, b, t, false);
    }
    h.role = null; h.grab = null; h.since = null;
  }

  // ---- touch, pencil and mouse ----
  down(id, p, t, mouse) {
    const me = { p, t, t0: t, start: p, mouse };
    this.pointers.set(id, me);
    const grab = !this.locked && this.endNear(p, mouse ? 16 : 30);
    if (grab) { me.grab = this.hold(grab, p); return; }
    this.forget(id + 0.5); this.sweep(p, p, 0, t, id + 0.5, { mute: true });
    if (this.draft || this.locked) return;
    if (mouse) { this.draft = { ptr: [id, id], a: p, b: p }; return; }
    for (const [oid, o] of this.pointers)               // two fingers set down close together stretch a string
      if (oid !== id && !o.mouse && !o.grab && t - o.t0 < 350 && dist(o.p, p) < this.diag * 0.17 && dist(o.p, o.start) < 24) {
        this.draft = { ptr: [oid, id], a: o.p, b: p }; return;
      }
  }
  move(id, p, t) {
    let me = this.pointers.get(id);
    if (!me) { this.pointers.set(id, { p, t, t0: t, start: p, mouse: true, hover: true }); return; }
    if (me.grab) this.drag(me.grab, p);
    else if (this.draft?.ptr?.includes(id)) {
      if (this.draft.ptr[0] === id && this.draft.ptr[1] !== id) this.draft.a = p; else this.draft.b = p;
    } else if (t - me.t < 130) this.sweep(me.p, p, Math.max(t - me.t, 4), t, id + 0.5);
    me.p = p; me.t = t;
  }
  up(id, t, cancelled) {
    const me = this.pointers.get(id);
    this.pointers.delete(id);
    if (!me) return;
    if (me.grab) this.drop(me.grab, t);
    if (this.draft?.ptr?.includes(id)) {
      const { a, b } = this.draft; this.draft = null;
      if (!cancelled) this.add(a, b, t);
    }
  }
}
