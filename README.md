# Air Guitar: Hand Tracking Music in Your Browser

Play air guitar with nothing but a webcam. Pinch the air to make a string, then flick it to pluck it. Real-time hand tracking with MediaPipe, guitar sound with Web Audio.

[![Making strings in the air with two hands and plucking them](media/demo.gif)](https://profdayat.github.io/air-guitar-hand-tracking/)

**[Play the live demo](https://profdayat.github.io/air-guitar-hand-tracking/)** (needs a webcam; the first load downloads about 10 MB)

[Watch the 26-second video with sound](media/air-guitar-short.mp4). The sound was re-created afterwards with the app's own synthesizer from the recorded notes.

Everything runs in the browser. The camera video is processed on your own computer and is never sent anywhere.

## Running it locally

```bash
git clone https://github.com/profdayat/air-guitar-hand-tracking.git
cd air-guitar-hand-tracking
```

You need a webcam, speakers or headphones, and Chrome or Edge.

**Linux / macOS** (requires Python 3)

```bash
./run.sh          # or ./run.sh 9000 to use another port
```

Then open <http://localhost:8765>.

**Windows**

Double-click `run.bat`. The browser opens by itself. Python is not required.

Click **Start** and allow camera access. Don't open `index.html` directly, because browsers block JavaScript modules loaded from local files.

## How to play

1. Pinch thumb and index finger on **both hands** until a string appears.
2. Move your hands apart for lower notes, closer together for higher notes.
3. Open your fingers. The string stays in the air (up to 6 strings).
4. Flick a string with your index or middle finger. Faster flicks are louder.

| Action | How |
|---|---|
| Move the end of a string | Pinch the end and hold still for a moment |
| Delete one string | Bring its two ends together, then let go |
| Remove the last string | **Undo** button or `Z` |
| Delete all strings | **Clear all** button or `C` |
| Change the scale | **Scale** menu below the video |

## Getting the best response

- Use a well-lit room. Webcams usually slow down and blur in low light.
- Use wired speakers or headphones. Bluetooth adds a noticeable delay.
- The panel at the bottom right shows camera fps, tracking time, and audio delay.

## How it works

```
webcam -> hand-worker.js -> engine.js -> pluck-worklet.js -> speakers
          (21 points/hand)  (gestures) \-> render.js -> screen
```

| File | Purpose |
|---|---|
| `js/main.js` | Connects the camera, tracker, sound, and display |
| `js/hand-worker.js` | Detects hands with MediaPipe in a separate thread |
| `js/engine.js` | Turns finger positions into strings and plucks |
| `js/pluck-worklet.js` | Pluck sound (Karplus-Strong) on the audio thread |
| `js/audio.js` | Guitar body resonance and room reverb |
| `js/render.js` | Draws hands, strings, and sparks |
| `run.sh`, `run.bat`, `server.ps1` | Local server |
| `vendor/`, `models/` | MediaPipe 1.5.0 and its hand model |

## Adjusting sensitivity

Edit the values in `CFG` in `js/engine.js`, then reload the page.

| Problem | What to change |
|---|---|
| Strings sound by accident | Raise `pluckMinSpeed` |
| Gentle plucks make no sound | Lower `pluckMinSpeed` |
| Pinches are hard to detect | Raise `pinchOn` (keep it below `pinchOff`) |
| Sound plays before the finger reaches the string | Lower `lookaheadMs` |
| You want lower or higher notes | Change `lowestMidi` (40 = E2) |

## Troubleshooting

- **Camera permission denied:** click the camera icon in the address bar, allow access, and try again.
- **Black picture:** check that the lens is not covered and camera access is on in your system settings, or press **Switch camera**. `light 0` in the info panel means the camera itself is sending black frames.
- **Camera already in use:** close Zoom, Teams, or any other app using the camera.
- **Hand detection problems on the GPU:** open <http://localhost:8765/?delegate=cpu>. This is usually slower.
- **Port 8765 already in use:** on Linux or macOS, run `./run.sh 9000`. On Windows, change `$Port` in `server.ps1`.

## Credits

- Hand tracking: [MediaPipe](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker) by Google, Apache 2.0 license (`vendor/LICENSE`, `vendor/NOTICE`).
- Inspired by Yurii Kulyzhskyi's "playing strings in mid air" video. The app code here was written from scratch.

## License

[MIT](LICENSE) © 2026 profdayat. The MediaPipe files in `vendor/` and `models/` are by Google and stay under the Apache 2.0 license.
