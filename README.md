# HandHop

An ASL learning game for the browser. HandHop watches your hand through the webcam and tells you whether you signed a letter or basic sign correctly. In the runner game, signing the letter on each crate makes Hop jump.

Team: Michael Kukura and Arjun Bahel. 15.S23 AI Builder Space, Fall 2026.

## Run it

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:5173 in Chrome (or another regular browser) and click **Turn on camera**. The camera needs `localhost` or HTTPS, and embedded preview panes may block it. The first load downloads the ~7.5 MB hand model from Google, and after that the browser caches it.

Other commands:

```bash
npm test          # recognition unit tests (synthetic hands, no camera needed)
npm run build     # typecheck + production build into dist/
```

No camera handy? Open Settings (⚙︎) and turn on **Keyboard mode**: pressing the target letter (or Enter) counts as a correct sign.

## What's in this first pass

| Screen | What it does |
| --- | --- |
| **Practice** | Shows one letter/sign at a time with a picture of the handshape (animated for motion signs), a hold ring, and right/wrong feedback: a green ✓ flash over the camera when correct, a red ✕ flash and shake when wrong. Decks: Alphabet, Basic signs, Look-alikes (A S T M N E U V R), Everything, plus "Missed signs" from a game. **Browse all signs** opens a gallery of every sign; click one to practice it. |
| **Play** | The runner. Crates roll toward Hop, and signing the highlighted crate's letter makes Hop jump and smash it. You get 3 hearts, and the game-over screen links to practice for the signs you missed. Difficulty (Easy / Normal / Hard) sets how fast the level moves: about 7, 5 or 3 seconds per sign at the start, speeding up as you clear crates. Best scores are kept per difficulty. |
| **Train** | The lab. Record 30-frame samples per letter for a k-NN model, watch the live scores from both recognizers, see detected motion signs, and inspect the raw hand measurements. Export and import samples as JSON. J and Z are movements, so selecting them opens a live tester with a fingertip trail and a detection count instead of recording. |

Signs covered: all 26 letters (J and Z use motion) and *hello, thank you, please, sorry, yes, no*.

## How recognition works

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

## Honest status / known gaps

This is a first pass. The unit tests check that the geometry and rules point the right way using a synthetic hand. **Accuracy on real hands is still unmeasured.**

- **Expect tuning, especially for the brief's flagged look-alikes:** A/S/T/M/N/E (which depend on thumb placement and MediaPipe's noisy depth) and U/V/R. The Train screen shows live scores and a *Hand measurements* panel while you sign, then adjust the thresholds in `staticRules.ts`.
- **J and Z thresholds are guesses.** Try them on the Train screen; the *Motion signs* log shows when they fire.
- **Word signs are rough approximations without face/body tracking.** Adding MediaPipe's Face Landmarker would let *hello*, *thank you*, *please*, and *sorry* check location properly.
- **Only one hand is tracked** (`numHands: 1`).
- **The sign pictures are drawn by code from a simple hand model** (`src/hand/handModel.ts`), not traced from reference photos. They've been checked by eye only, so have a fluent signer review them, especially M, N, T, E and the word signs. Each pose is a few numbers and easy to adjust.

## Pooling training data (for the "works for someone else" goal)

1. Each volunteer records letters on the Train screen and clicks **Export**.
2. Combine the files and save the result as `public/data/samples.json`. The app loads it automatically for anyone who hasn't recorded their own samples.
3. To test generalisation, train on everyone except one person and have that person play.

The JSON format is `{ app: "handhop", featureVersion, samples: [{ label, f: number[] }] }`. Bump `FEATURE_VERSION` in `knn.ts` if you change `knnFeatures()`, because old recordings become incompatible.

## Project layout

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

## Ideas for next iterations

- Measure accuracy: add a "quiz yourself" mode on Train that logs a confusion matrix.
- Replace k-NN with a small neural net (TensorFlow.js or ONNX) trained on pooled samples.
- Add face landmarks for location-dependent word signs.
- Stretch goals from the brief: levels, streak rewards, and per-letter progress.
