# 🐰 HandHop

**Learn the ASL alphabet by playing a game. Your webcam checks every sign.**

### ▶ [Play HandHop](https://mkukurav.github.io/handhop/)

Works in Chrome, Edge, Firefox or Safari on a laptop with a webcam. No install and no account needed, and your video never leaves your device.

---

## Why we built it

If you want to learn sign language today, you've basically got two options. You can pay for classes, which are expensive and only meet once in a while, so you don't get much practice. Or you can teach yourself on YouTube, which is free, but nobody tells you if you're signing it right. Either way, drilling the alphabet over and over gets boring fast.

So we built **HandHop**. It uses your webcam and a computer vision model to give you real-time feedback on your signs, all inside a game.

## How to play

### 🏃 Play

Hop the bunny runs across the screen, and crates roll toward Hop, each with a letter on it. **Sign the letter to make Hop jump.** Sign it in time and Hop clears the crate. Too slow and Hop bumps into it. Three bumps and the run is over.

- **Signs:** the alphabet (A–Z), basic signs (*hello, thank you, please, sorry, yes, no*), or everything mixed together.
- **Speed:** Easy, Normal or Hard. Harder levels move faster from the start and keep speeding up as you go.
- **After a run:** you'll see your score, your best streak and the signs that got past you. One click sends those signs to Practice.
- **Music:** pick a soundtrack in Settings (⚙︎). *Drive*, *Chill*, *Quest* or *Bouncy*.

### ✋ Practice

When you want to slow down, Practice shows one sign at a time. Tap **Show me how** to see the handshape, or an animation for signs that move. Then try it in front of your camera. A green ✓ means you got it. A red ✕ with a shake means try again. You can drill the alphabet, the basic signs, the easily confused **look-alikes** (A S T M N E U V R), or just the signs you missed in your last game. **Browse all signs** opens a picture gallery of everything HandHop knows.

### 🧪 Train

HandHop works out of the box, but you can record your own examples so it recognises *your* hands better. This is also where we tune the recogniser.

## What HandHop understands

- **All 26 letters**, including **J** and **Z**, which are drawn in the air. A yellow trail follows your fingertip so you can see the motion.
- **Six first signs:** *hello, thank you, please, sorry, yes, no*.

**Tips:** sit about an arm's length from the camera, sign with one hand in good light, and keep your hand inside the frame. No webcam? Turn on **Keyboard mode** in Settings to try the game with your keyboard.

## Team

Built by **Michael Kukura** and **Arjun Bahel** for 15.S23 AI Builder Space at MIT, Fall 2026.

HandHop is a learning aid and an early prototype, not a substitute for learning from Deaf signers. Recognition is still being tuned, so if it gets a sign wrong, it may be us, not you.

---

## For developers

### Run it locally

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:5173 and click **Turn on camera**. The camera needs `localhost` or HTTPS. The first load downloads the ~7.5 MB hand model from Google, which the browser then caches.

```bash
npm test          # recognition unit tests (synthetic hands, no camera needed)
npm run build     # typecheck + production build into dist/
```

Every push to `main` runs the tests and redeploys the site to GitHub Pages (`.github/workflows/deploy.yml`).

### How recognition works

```
webcam → MediaPipe Hand Landmarker (21 3D points per hand, ~30 fps, in-browser)
       → features.ts      finger bends, thumb position, spread, directions (palm-size normalised)
       → staticRules.ts   24 static letters scored by fuzzy rules   ┐
         knn.ts           …or by a k-NN trained on your recordings ├→ matcher.ts → game / practice
       → motion.ts        J, Z, and word signs from 2 s of movement ┘
```

- **Rules (default).** These work with no training data. Each letter is a list of fuzzy conditions such as "index straight", "thumb tip between the index and middle fingers", or "pointing sideways", combined with a geometric mean. They're tuned by hand in `src/recognition/staticRules.ts`.
- **Trained model (k-NN).** It's fed by the Train screen. In **Auto** mode it takes over once it has samples for 12 or more letters. You can also force either recognizer in Settings.
- **Motion signs.** These look for patterns in the last 2 seconds of fingertip and knuckle paths. Z is across, diagonal back-and-down, across. J is down, then a hook. *Yes* is a nodding fist. *Please* and *sorry* are circles. There's no face tracking yet, so "at the forehead/chin" is approximated by height in the frame.
- **Handshape runs.** Each motion detector only looks at the latest stretch of frames where your hand is in the sign's handshape, so raising your hand into place first doesn't spoil the match. A yellow trail on the camera shows the tracked fingertip during motion signs.
- **Matching.** Static signs must be held: 600 ms in Practice, 300 ms in the game. A motion sign counts as soon as its detector fires, and only the current target's detector runs.

### Honest status / known gaps

This is a first pass. The unit tests check that the geometry and rules point the right way using a synthetic hand. **Accuracy on real hands is still unmeasured.**

- **Expect tuning, especially for the brief's flagged look-alikes:** A/S/T/M/N/E (which depend on thumb placement and MediaPipe's noisy depth) and U/V/R. The Train screen shows live scores and a *Hand measurements* panel while you sign, then adjust the thresholds in `staticRules.ts`.
- **J and Z thresholds are guesses.** Try them on the Train screen; the *Motion signs* log shows when they fire.
- **Word signs are rough approximations without face/body tracking.** Adding MediaPipe's Face Landmarker would let *hello*, *thank you*, *please*, and *sorry* check location properly.
- **Only one hand is tracked** (`numHands: 1`).
- **The sign pictures are drawn by code from a simple hand model** (`src/hand/handModel.ts`), not traced from reference photos. They've been checked by eye only, so have a fluent signer review them, especially M, N, T, E and the word signs. Each pose is a few numbers and easy to adjust.

### Pooling training data (for the "works for someone else" goal)

1. Each volunteer records letters on the Train screen and clicks **Export**.
2. Combine the files and save the result as `public/data/samples.json`. The app loads it automatically for anyone who hasn't recorded their own samples.
3. To test generalisation, train on everyone except one person and have that person play.

The JSON format is `{ app: "handhop", featureVersion, samples: [{ label, f: number[] }] }`. Bump `FEATURE_VERSION` in `knn.ts` if you change `knnFeatures()`, because old recordings become incompatible.

### Project layout

```
src/
  main.ts                 hash router (#/practice, #/play, #/train)
  app.ts                  settings, shared recognizer + k-NN model
  vision/handTracker.ts   webcam + MediaPipe (one shared instance)
  recognition/
    types.ts              landmark indices, HandFrame
    signs.ts              the sign catalog + how-to text + decks
    features.ts           landmarks → measurements
    staticRules.ts        rule-based letter scores  ← tune here
    motion.ts             J / Z / word detectors     ← and here
    knn.ts                trainable classifier + import/export
    recognizer.ts         combines the above per frame
    matcher.ts            "did they sign the target?" (hold timing)
  hand/handModel.ts       kinematic hand + one pose per sign (drives pictures AND tests)
  game/runner.ts          canvas runner game + Hop the mascot + difficulty presets
  screens/                home, practice, signs (gallery), play, train
  ui/                     camera view, target card, hand drawing, sign demos, settings, sounds
tests/                    fake camera frames from the hand model + recognition tests
```

### Ideas for next iterations

- Measure accuracy: add a "quiz yourself" mode on Train that logs a confusion matrix.
- Replace k-NN with a small neural net (TensorFlow.js or ONNX) trained on pooled samples.
- Add face landmarks for location-dependent word signs.
- Stretch goals from the brief: levels, streak rewards, and per-letter progress.
