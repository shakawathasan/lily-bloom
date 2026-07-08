# Lumière Booth — AI Vintage Photo Booth

A browser-based, nostalgic photo booth built with vanilla HTML/CSS/JS and
real-time hand tracking via MediaPipe Hands. No build step, no frameworks.

## Run it

Browsers block camera access and ES module imports over `file://`, so serve
the folder locally, then open it:

```bash
cd vintage-photobooth
python3 -m http.server 8080
# or: npx serve .
```

Visit `http://localhost:8080` and allow camera access. An internet
connection is required once, to load MediaPipe Hands from jsDelivr's CDN.

**Browser support:** latest Chrome, Edge, or Safari on desktop/mobile.
Camera + WebGL + Web Audio are required.

## How it works

1. **Idle** — the camera watches for two hands raised into frame.
2. **Activate** — a vintage camera rig animates on, shutter/focus sounds
   play, film grain appears, and the filter panel slides up.
3. **Choose a look** — pick from 15 live-preview film filters, a strip
   length (2/3/4 photos), and a countdown length (5/7/10s).
4. **Capture** — start the session (button or a 👍 thumbs-up). Each shot
   gets its own countdown, focus/zoom animation, shutter sound, and flash.
5. **Develop & print** — the shots are composed into a real photo-booth
   strip (white border, paper grain, timestamp, optional caption, logo)
   which visibly ejects and curls out of a printer slot at the bottom.
6. **Finish** — download PNG, download a 3x hi-res version, print, share
   (Web Share API where supported), or take another strip.

## Gestures (MediaPipe Hands, 2-hand tracking)

| Gesture | Effect |
|---|---|
| Both hands raised | Wake the booth from idle |
| ✋ Open palm | Cancel back to idle |
| 👍 Thumbs up | Confirm / start capture |
| Swipe one hand ← / → | Change filter |
| 🤏 Pinch (thumb + index) | Slight live zoom on the preview |

Gesture detection uses simple, fast landmark-geometry heuristics (finger
extension relative to the wrist, thumb position, fingertip distance) rather
than a separate gesture-classification model, so it runs smoothly on modest
hardware.

## Structure

```
vintage-photobooth/
├── index.html          markup for every screen/state
├── css/style.css        design system + all animation
└── js/
    ├── main.js          state machine, render loop, capture flow, UI wiring
    ├── hands.js          MediaPipe Hands wrapper + gesture heuristics
    ├── filters.js        the 15 filter presets (CSS filter + FX params)
    ├── audio.js           all sound effects, synthesized with Web Audio API
    └── strip.js           canvas composition of the final printed strip
```

## Notes & limitations

- All sound effects (shutter, focus click, beeps, film roll, printer hum,
  eject whoosh, ambience) are synthesized in-browser with the Web Audio
  API — there are no external audio files to license or host. Swap in real
  samples in `js/audio.js` if you'd prefer recorded sound.
- Filters are implemented with canvas `ctx.filter` color grading plus
  layered overlays (grain, vignette, light leaks, chromatic aberration,
  scanlines, halftone, film-burn glow) rather than per-pixel convolution,
  which keeps everything running at 60fps on ordinary laptops and phones.
- Photos are captured directly from the already-filtered live preview, so
  what you see is exactly what prints.
