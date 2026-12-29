import { Engine, SCALES, nameOf } from './engine.js';
import { Sound } from './sound.js';

const $ = id => document.getElementById(id);
const canvas = $('canvas'), g = canvas.getContext('2d'), video = $('video');
const COLOURS = ['#ffd35c', '#ff8f6b', '#ff9ecb', '#c9b6ff', '#8fe3ff', '#a8f0b8', '#fff3df'];
const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sound = new Sound();
const wobble = new Map();                               // string id -> how it is shaking
const sparks = [], lines = [];
let W = 0, H = 0, landmarker = null, stream = null, showTracking = true;
let fps = 0, lastFrame = -1, lastDetect = 0, lastHand = 0, dark = false, step = 0, stepAt = 0;

const engine = new Engine((type, e) => {
  if (type === 'pluck') { play(e.s, e.at, e.velocity, `flick ${e.px} px/s`); if (stream && step === 1) next(); }
  if (type === 'string') {
    if (sound.ctx) setTimeout(() => sound.warm(engine.midi(e.s)), 0);
    if (!e.quiet) { play(e.s, 0.5, 0.5, `let go, ${e.px} px`); if (stream && step === 0) next(); }
  }
  if (type === 'tuned') play(e.s, 0.5, 0.4, 'retuned');
  if (type === 'pinch') say(e.grab ? 'grabbed an end' : `fingers touch, gap ${e.h.gap.toFixed(2)}`, 'pinch');
  if (type === 'stretch') say('both hands pinch', 'pull a string');
  if (type === 'short') say('too short', 'let it go');
  if (type === 'hand') say('new hand, 21 points', 'follow it');
  if (type === 'lost') say('hand left the picture', 'let it go');
  if (type === 'gone') { wobble.delete(e.s.id); say('string removed', ''); }
  if (type === 'hush') { hush(); say('fist', 'silence'); }
  if (type === 'full') tell('That is 16 strings, the most it holds. Remove one first.');
  if (['string', 'tuned', 'gone'].includes(type)) keep();
});

function hush() { sound.hush(); wobble.clear(); }

// ---- remembering the layout on this device ----
let keeping = 0;
function keep() {
  clearTimeout(keeping);
  keeping = setTimeout(() => { try { localStorage.setItem('air-strings', JSON.stringify({ scale: engine.scale, ease: engine.pinchEase, strings: engine.snapshot() })); } catch {} }, 300);
}
function recall() {
  let was = null;
  try { was = JSON.parse(localStorage.getItem('air-strings')); step = localStorage.getItem('air-strings-learnt') ? 3 : 0; } catch {}
  if (was && Object.hasOwn(SCALES, was.scale)) engine.scale = was.scale;
  if (was && [0.8, 1, 1.25].includes(was.ease)) engine.pinchEase = was.ease;
  if (Array.isArray(was?.strings)) engine.restore(was.strings.slice(0, 16), -1000); else engine.harp(-1000);
}

// ---- one line of guidance, big enough to read from where you play ----
const STEPS = ['Pinch thumb and finger on both hands, pull apart, then let go.', 'Now flick a fingertip through a string.',
  'To remove a string, pinch one end and drop it in the bin. Make a fist to silence everything.'];
let told = '', toldUntil = 0;
function tell(text, ms = 5000) { told = text; toldUntil = performance.now() + ms; }
function next() {
  step++; stepAt = performance.now();
  if (step === 2) try { localStorage.setItem('air-strings-learnt', '1'); } catch {}
}
function status() {
  const now = performance.now();
  if (sound.asleep) return 'Tap the screen to turn the sound on.';
  if (now < toldUntil) return told;
  if (!stream) return HOME;
  if (now - lastDetect > 1500) return 'The camera has paused. Tap the screen to wake it.';
  if (now - lastHand > 3500) return dark ? 'It is too dark to see your hands. Add some light.' : 'Show your hands to the camera.';
  if (engine.locked) return '';
  if (step === 2 && now - stepAt > 12000) step = 3;
  return STEPS[step] || '';
}
const HOME = 'Swipe across the strings to play. Put two fingers down together and spread them to stretch a new one.';
const tiny = Object.assign(document.createElement('canvas'), { width: 16, height: 9 }), peek = tiny.getContext('2d', { willReadFrequently: true });
setInterval(() => {
  if (document.body.classList.contains('busy')) return;
  if (stream && performance.now() - lastHand > 2500 && video.readyState >= 2) {
    peek.drawImage(video, 0, 0, 16, 9);
    const d = peek.getImageData(0, 0, 16, 9).data; let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1;
    dark = sum / 144 < 38;
  }
  const text = status();
  if ($('tip').textContent !== text) $('tip').textContent = text;
}, 250);

const colour = s => COLOURS[s.note % SCALES[engine.scale].steps.length];

function play(s, at, velocity, why) {
  const midi = engine.midi(s), x = s.a.x + (s.b.x - s.a.x) * at, y = s.a.y + (s.b.y - s.a.y) * at;
  sound.pluck(s.id, midi, velocity, Math.max(-0.8, Math.min(0.8, (x / W) * 2 - 1)));
  wobble.set(s.id, { t: performance.now(), size: 5 + 20 * velocity, at });
  say(why, `play ${nameOf(midi)}`);
  if (!calm) for (let i = 0; i < 6 + 12 * velocity; i++) {
    const a = Math.random() * 6.283, v = (0.05 + Math.random() * 0.3) * (0.4 + velocity);
    sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, c: colour(s) });
  }
  if (sparks.length > 160) sparks.splice(0, sparks.length - 160);
}

function say(a, b) { lines.push([a, b]); if (lines.length > 8) lines.shift(); }

setInterval(() => {                                     // the log is text, so redraw it only a few times a second
  if (!stream || !showTracking) return;
  const live = performance.now() - lastDetect < 1500, hands = live ? engine.hands.filter(h => h.visible).length : 0;
  const rows = [[`hands ${hands}  strings ${engine.strings.length}`, `${live ? Math.round(fps) : 0} fps`], ...lines];
  $('log').replaceChildren(...rows.map(r => {
    const p = document.createElement('p');
    p.append(...r.map(v => Object.assign(document.createElement('span'), { textContent: v })));
    return p;
  }));
}, 160);

function resize() {
  const r = $('stage').getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
  W = r.width; H = r.height;
  canvas.width = Math.round(W * d); canvas.height = Math.round(H * d);
  g.setTransform(d, 0, 0, d, 0, 0);
  engine.resize(W, H);
}

function harp() { hush(); engine.harp(performance.now() - 1000); keep(); }

// ---- drawing ----
function stroke(pts, width, style, alpha) {
  g.globalAlpha = alpha; g.lineWidth = width; g.strokeStyle = style;
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
}
function drawString(a, b, c, now, id, label) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
  const w = wobble.get(id), age = w ? (now - w.t) / 1000 : 9;
  let size = w && !calm ? Math.min(w.size, len * 0.09) * Math.exp(-age * 2.6) : 0;
  if (size < 0.3) size = 0;
  const curve = k => {
    if (!size) return [[a.x, a.y], [b.x, b.y]];
    const out = [];
    for (let i = 0; i <= 20; i++) {
      const u = i / 20, y = size * (Math.sin(Math.PI * u) * Math.cos(age * 95 + k) + 0.35 * Math.sin(2 * Math.PI * u) * Math.cos(age * 170 + k * 2));
      out.push([a.x + dx * u + nx * y, a.y + dy * u + ny * y]);
    }
    return out;
  };
  g.globalCompositeOperation = 'lighter';
  const main = curve(0), hot = Math.min(1, size / 10);
  stroke(main, 14 + 8 * hot, c, 0.1 + 0.12 * hot);
  stroke(main, 7, c, 0.28);
  if (size) for (const k of [1.3, 2.6, 3.9]) stroke(curve(k), 1, c, 0.6);
  g.globalCompositeOperation = 'source-over';
  stroke(main, 3.4, c, 1); stroke(main, 1.4, '#fff', 0.95);
  g.globalAlpha = 1; g.fillStyle = '#fff';
  for (const p of [a, b]) { g.beginPath(); g.arc(p.x, p.y, 5, 0, 7); g.fill(); }
  if (label) {
    g.font = `700 ${stream ? 20 : 16}px ui-rounded, system-ui, sans-serif`; g.textAlign = 'center';
    const x = a.x + dx / 2 + nx * (ny > 0 ? -16 : 16), y = a.y + dy / 2 + (ny > 0 ? -ny : ny) * 16 + 5;
    g.lineWidth = 4; g.strokeStyle = '#22070ecc'; g.strokeText(label, x, y); g.fillText(label, x, y);
  }
}
function drawHand(h) {
  g.globalAlpha = 0.95; g.strokeStyle = '#ff3b30'; g.lineWidth = 2;
  g.beginPath();
  for (const [i, j] of BONES) { g.moveTo(h.pts[i].x, h.pts[i].y); g.lineTo(h.pts[j].x, h.pts[j].y); }
  g.stroke(); g.fillStyle = '#7dff5a';
  for (const p of h.pts) { g.beginPath(); g.arc(p.x, p.y, 4, 0, 7); g.fill(); }
  if (h.pinch) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(h.at.x, h.at.y, 15, 0, 7); g.stroke(); }
}

let before = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(now - before, 50); before = now;
  if (landmarker && stream) detect();
  g.clearRect(0, 0, W, H);
  if (engine.holding) {
    const b = engine.bin;
    g.globalAlpha = 0.9; g.fillStyle = '#22070e'; g.strokeStyle = '#fff3df'; g.lineWidth = 2; g.setLineDash([7, 6]);
    g.beginPath(); g.arc(b.x, b.y, b.r, 0, 7); g.fill(); g.stroke(); g.setLineDash([]);
    g.globalAlpha = 1; g.fillStyle = '#fff3df'; g.font = '700 17px ui-rounded, system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText('Drop to', b.x, b.y - 4); g.fillText('remove', b.x, b.y + 17);
  }
  if (showTracking && stream) for (const h of engine.hands) if (h.visible) drawHand(h);
  for (const s of engine.strings) drawString(s.a, s.b, colour(s), now, s.id, nameOf(engine.midi(s)));
  if (engine.draft) {
    const d = engine.draft, ghost = { a: d.a, b: d.b, note: 0 };
    ghost.note = engine.noteFor(ghost);
    drawString(d.a, d.b, colour(ghost), now, 0, nameOf(engine.midi(ghost)));
  }
  for (let i = sparks.length - 1; i >= 0; i--) {
    const p = sparks[i];
    p.life -= dt / 550; if (p.life <= 0) { sparks.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.0005 * dt;
    g.globalAlpha = p.life; g.fillStyle = p.c; g.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
  }
  g.globalAlpha = 1;
}

// ---- hand tracking ----
function detect() {
  if (video.readyState < 2 || video.currentTime === lastFrame || !video.videoWidth) return;
  lastFrame = video.currentTime;
  const t = performance.now();
  let found;
  try { found = landmarker.detectForVideo(video, t); }
  catch (e) { console.error(e); landmarker = null; begin('CPU').catch(e => stop(why(e))); return; }
  if (lastDetect) fps += 0.1 * (1000 / Math.max(t - lastDetect, 1) - fps);
  lastDetect = t;
  if (found.landmarks.length) lastHand = t;
  // The picture fills the stage and is mirrored, so do the same to the points.
  const k = Math.max(W / video.videoWidth, H / video.videoHeight), vw = video.videoWidth * k, vh = video.videoHeight * k;
  engine.update(found.landmarks.map(l => l.map(p => ({ x: W - ((W - vw) / 2 + p.x * vw), y: (H - vh) / 2 + p.y * vh, z: p.z * vw }))), t);
}

let model = null, wasm = null, Hands = null;
const MODEL_SHA = 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1', MODEL_SIZE = 7819105;
// Google's own copy is quickest. The bundled copy is the fallback, for offline use or a strict host.
async function getModel(url, patience) {
  const quit = new AbortController(); let timer = 0;
  const wait = () => { clearTimeout(timer); timer = setTimeout(() => quit.abort(), patience); };
  wait();
  try {
  const r = await fetch(url, { credentials: 'omit', signal: quit.signal });
  if (!r.ok) throw new Error('The hand model did not load (' + r.status + ')');
  const whole = new Uint8Array(MODEL_SIZE), reader = r.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    wait(); whole.set(value, got); got += value.length;
    $('fill').style.width = (90 * got) / MODEL_SIZE + '%';
  }
  const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', whole))].map(b => b.toString(16).padStart(2, '0')).join('');
  if (sum !== MODEL_SHA) throw new Error('The hand model arrived damaged.');
  return whole;
  } catch (e) { throw quit.signal.aborted ? new Error('The download stalled. Check the connection and try again.') : e; }
  finally { clearTimeout(timer); }
}
async function begin(delegate) {
  if (!model) {
    const { FilesetResolver, HandLandmarker } = await import('./vendor/vision_bundle.mjs');
    Hands = HandLandmarker;
    wasm = await FilesetResolver.forVisionTasks(new URL('vendor/wasm', location.href).href);
    try { model = await getModel('https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', 5000); }
    catch { model = await getModel('vendor/hand_landmarker.task', 20000); }
  }
  $('stateText').textContent = 'Starting hand tracking';
  const make = d => Hands.createFromOptions(wasm, {
    baseOptions: { modelAssetBuffer: model.slice(), delegate: d }, runningMode: 'VIDEO', numHands: 2,
    minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  try { landmarker = await make(delegate); }
  catch (e) { if (delegate === 'CPU') throw e; console.warn('GPU unavailable, using CPU', e); landmarker = await make('CPU'); }
  $('fill').style.width = '100%';
}

function why(e) {
  console.error(e);
  return e?.name === 'NotAllowedError' ? 'The camera is blocked here. Open this link in Safari or Chrome, not inside another app, allow the camera, then tap the button again. You can still play by touch.'
    : e?.name === 'NotFoundError' ? 'No camera found. You can still play by touch.'
    : e?.name === 'NotReadableError' ? 'Another app is using the camera. Close it and try again.'
    : !navigator.mediaDevices ? 'The camera needs a secure https link. You can still play by touch.'
    : 'Hand tracking did not start. ' + (e?.message || '') + ' You can still play by touch.';
}
function stop(message) {
  const old = stream; stream = null;
  old?.getTracks().forEach(t => { t.onended = null; t.stop(); });
  video.srcObject = null; engine.dropHands();
  document.body.classList.remove('busy', 'live');
  if (message) tell(message, 20000);
}

$('go').onclick = async () => {
  sound.wake(); toldUntil = 0;
  document.body.classList.add('busy');
  $('fill').style.width = '0'; $('stateText').textContent = 'Loading hand tracking (first time only)';
  let mine = null;
  try {
    if (!navigator.mediaDevices) throw new Error('');
    mine = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } } });
    stream = mine;
    const track = mine.getVideoTracks()[0];
    track.onended = () => { if (stream === mine) stop('The camera stopped. Tap the button to start it again.'); };
    video.srcObject = mine; await video.play();
    if (!landmarker) await begin('GPU');
    if (stream !== mine) return;                        // it was stopped while loading, and that already said so
    if (track.readyState !== 'live') return stop('The camera stopped. Tap the button to start it again.');
    lastDetect = lastHand = stepAt = performance.now(); fps = 0; lines.length = 0;
    document.body.classList.remove('busy'); document.body.classList.add('live');
    stayAwake();
  } catch (e) { if (!mine || stream === mine) stop(why(e)); }
};
$('off').onclick = () => stop();
async function stayAwake() { try { await navigator.wakeLock?.request('screen'); } catch {} }

// ---- controls ----
for (const [k, s] of Object.entries(SCALES)) $('scale').add(new Option(s.name, k));
$('scale').onchange = e => { engine.setScale(e.target.value); keep(); if (sound.ctx) for (const s of engine.strings) sound.warm(engine.midi(s)); };
$('ease').onchange = e => { engine.pinchEase = Number(e.target.value); keep(); };
$('harp').onclick = harp;
$('undo').onclick = () => { if (!engine.undo(performance.now() - 1000)) tell('Nothing to undo.', 2000); keep(); };
$('clear').onclick = () => { hush(); engine.clear(); keep(); };
$('lock').onclick = e => {
  engine.locked = !engine.locked; e.currentTarget.setAttribute('aria-pressed', engine.locked);
  tell(engine.locked ? 'Locked. Your hands can only play, not move or add strings.' : 'Unlocked. You can stretch and move strings again.', 3500);
};
$('track').onclick = e => { e.currentTarget.setAttribute('aria-pressed', (showTracking = !showTracking)); $('log').classList.toggle('on', showTracking); };
$('log').classList.add('on');

const at = e => ({ x: e.clientX, y: e.clientY });
canvas.onpointerdown = e => { try { canvas.setPointerCapture(e.pointerId); } catch {} engine.pointers.delete(e.pointerId); engine.down(e.pointerId, at(e), performance.now(), e.pointerType === 'mouse'); };
canvas.onpointermove = e => {
  if (e.pointerType !== 'mouse' && !engine.pointers.has(e.pointerId)) return;
  engine.move(e.pointerId, at(e), performance.now());
};
canvas.onpointerup = e => engine.up(e.pointerId, performance.now());
canvas.onpointercancel = e => engine.up(e.pointerId, performance.now(), true);
for (const t of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(t, () => sound.wake(), { capture: true, passive: true });
addEventListener('click', () => { if (stream && video.paused) video.play().catch(() => {}); }, true);
for (const t of ['gesturestart', 'touchmove', 'contextmenu']) document.addEventListener(t, e => e.preventDefault(), { passive: false });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (sound.ctx) sound.wake();
  if (stream) { video.play().catch(() => {}); stayAwake(); }
});

new ResizeObserver(resize).observe($('stage'));
resize(); recall(); $('scale').value = engine.scale; $('ease').value = String(engine.pinchEase);
addEventListener('pageshow', () => { $('scale').value = engine.scale; $('ease').value = String(engine.pinchEase); });
requestAnimationFrame(frame);
window.airStrings = { engine, sound, get landmarker() { return landmarker; } };
