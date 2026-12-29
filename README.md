# Air strings

[![CI](https://github.com/parvbajaj10/air-strings/actions/workflows/ci.yml/badge.svg)](https://github.com/parvbajaj10/air-strings/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**A string instrument you play in the air.** Pinch with both hands and pull apart: a glowing string stays where you let go. Flick a fingertip through it and it rings. Long strings sound low, short ones high.

It runs in the browser on an iPad, laptop or phone, using only the camera. Plain JavaScript, no framework, nothing to install.

### [Play it: parv-strings.pages.dev](https://parv-strings.pages.dev)

![Two hands pinch and stretch a new string above a harp, then one hand strums down through all nine](docs/demo.gif)

*Recorded from the app with scripted hands in place of a camera picture.*

## How to play

Open the link in Safari or Chrome, tap **Play with my hands**, and allow the camera. Prop the screen up so both hands are in view, in good light.

| To | With your hands | On the screen |
|---|---|---|
| Make a string | Pinch firmly with both hands, fingertips touching, pull apart, let go | Put two fingers down together and spread them, or drag with a mouse |
| Play | Flick a fingertip through it. Faster is louder and brighter | Swipe across it, or move the mouse over it |
| Retune | Pinch one end and move it | Drag one end |
| Remove | Pinch one end and drop it in the bin | Drag one end to the bin |
| Silence everything | Make a fist | **Clear** also removes the strings |

- **Scales:** Hirajoshi (C D E♭ G A♭), Bhupali, minor pentatonic, Bhairav and major.
- **Lock** lets your hands play without moving or adding strings.
- Your strings and scale are remembered on the device. **Undo** goes back 40 steps.

Use the built-in speaker or wired headphones. Bluetooth adds a delay you will notice.

## Run it yourself

You need [Node.js](https://nodejs.org) 22 or newer. There are no packages to install.

```sh
git clone https://github.com/parvbajaj10/air-strings && cd air-strings
npm start          # http://localhost:8790
npm test           # gestures, undo, tuning
npm run bench      # accuracy benchmark, about 10 seconds
```

Browsers only allow the camera on `localhost` or over https, so to use another device you need an https address. `deploy.sh` puts it on Cloudflare Pages. Create a Pages project first, then:

```sh
PROJECT=your-project ./deploy.sh
```

## How it works

| File | What it does |
|---|---|
| `engine.js` | The rules: pinches, strings, plucks, scales, undo. No camera, screen or sound, so it can be tested alone |
| `sound.js` | Karplus-Strong synthesis: a burst of noise circles a short delay line and becomes a ringing string. No recordings |
| `app.js` | Camera, hand tracking, drawing and buttons |
| `server.mjs` | Local server that hands out only the files on its list |
| `build.mjs` | Folds the page and scripts into one file, so an update never arrives half old and half new |

[MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) finds 21 points on each hand in every camera frame. The engine turns those into gestures:

- **Pinch:** the gap between thumb and index tips, in hand sizes, including depth. An edge-on hand can look pinched in a flat picture. It takes touching fingertips to start a pinch, but a looser grip keeps it, so a string is not dropped halfway. Both must last two frames, so one blurred frame changes nothing.
- **Pluck:** a fast fingertip plays the moment it crosses a string. A slow one must come clearly out of the other side, so a finger resting on a string stays silent.
- **One stroke, one note:** four fingers sweeping through a string together play it once.
- **Pitch:** 24 notes, chosen by length as a share of the screen's diagonal, so every screen size behaves alike.

MediaPipe also offers 3D "world" points, which sound like the better choice for pinches. On photos of real hands they put visibly touching fingertips up to 0.74 hand sizes apart, so this uses image points with depth instead, where touching fingers read 0.15 to 0.20.

## How accurate is it?

`npm run bench` plays the instrument thousands of times with a simulated hand: camera noise, dropped frames, tilted wrists. At 30 frames a second:

| | First version | Now |
|---|---|---|
| Turning, relaxed hand mistaken for a pinch | 35% | 1% |
| Slow plucks missed | 2.8% | 0% |
| Normal open-hand flick plays a string exactly once | 0% | 98.5% |
| Two-hand stretch makes the right note, first try | 100% | 98.3% |

The stretch figure dropped on purpose: a firmer pinch means a rare second try, in return for far fewer accidental strings.

These are simulation results, not measurements of people playing. The pinch threshold was checked against 11 hands in photos, only three of them pinching firmly.

**Known limits**

- It has been tested in Chromium with a simulated camera and in Safari's engine at iPad size, not yet systematically on a real iPad.
- A very slow open-hand flick still plays twice about one time in five.
- Dim light, very fast hands and hands that overlap make tracking worse.

## Privacy

- Camera pictures are processed on your device and never uploaded. There is no account and no analytics.
- The hand model (8 MB) is downloaded from Google and checked against a known SHA-256. If that fails, the copy in `vendor/` is used.
- MediaPipe's library can report usage statistics to Google. `server.mjs` and `_headers` block that with a Content Security Policy. If you host this somewhere that ignores `_headers`, set the same policy there.

## Credits

- Inspired by a reel by [yurii17k](https://www.instagram.com/yurii17k/), who described the idea: pinch to stretch a string, length picks the note, finger speed sets the volume. This is an independent implementation with its own code.
- Hand tracking: [MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision) 1.5.0 by Google, Apache 2.0, included in `vendor/` with its [licence](vendor/LICENSE) and [notices](vendor/NOTICE).
- Synthesis: Kevin Karplus and Alex Strong, *Digital Synthesis of Plucked-String and Drum Timbres*, 1983.
- Built with [Claude Code](https://claude.com/claude-code).

## Licence

[MIT](LICENSE), except `vendor/`, which is Apache 2.0.
