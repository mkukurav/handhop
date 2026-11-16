/**
 * Rule-based recogniser for the 24 static letters (everything but J and Z).
 *
 * Each letter is a list of fuzzy conditions on the features from features.ts.
 * Every condition is a number in 0..1 ("how true is this?"). A letter's score
 * is the geometric mean of its conditions, so one badly-failed condition drags
 * the whole letter down, but small misses are forgiven.
 *
 * This works out of the box for any hand (no training), which is the point:
 * it's the baseline. Record samples on the Train screen to get a k-NN model
 * that learns from real hands.
 *
 * Tuning tip: open the Train screen, turn on "Show details", and watch the
 * feature values while making a sign. Adjust the numbers below to match.
 */
import type { Dir2, HandFeatures } from './features';
import { high, low, near } from './math';
import type { Prediction } from './types';

const up = (d: Dir2) => high(d.y, 0.35, 0.75);
const down = (d: Dir2) => high(-d.y, 0.3, 0.7);
const sideways = (d: Dir2) => high(Math.abs(d.x), 0.6, 0.85);

/** Partially bent: not straight, not fully curled (C, O). */
const bent = (flex: number) => high(flex, 0.7, 1.2) * low(flex, 2.5, 3.1);

type Conditions = number[];
export type LetterRule = (f: HandFeatures) => Conditions;

export const LETTER_RULES: Record<string, LetterRule> = {
  // ---- Fist family: A S T M N E — told apart by where the thumb is ----
  A: (f) => [
    ...fist(f),
    near(f.thumbAcross, -0.2, 0.35), // thumb beside the index finger
    low(f.thumbOut, 0.35, 0.6), // ...but not sticking out (that's L / Y)
    high(f.thumbHeight, 0.65, 0.9), // thumb points up
    f.straight.thumb,
  ],
  S: (f) => [
    ...fist(f),
    near(f.thumbAcross, 0.45, 0.35), // thumb across the fingers
    high(-f.thumbDepth, -0.05, 0.12), // in FRONT of the fingers
    high(f.thumbHeight - f.tipsHeight, -0.1, 0.1),
  ],
  T: (f) => [
    ...fist(f),
    near(f.thumbAcross, 0.15, 0.25), // between index and middle
    high(f.thumbHeight, 0.8, 1.0), // peeking out at the top
    low(f.straight.thumb, 0.3, 0.8),
  ],
  N: (f) => [
    ...fist(f),
    near(f.thumbAcross, 0.6, 0.22), // between middle and ring
    high(f.thumbDepth, -0.05, 0.1), // BEHIND the fingers
  ],
  M: (f) => [
    ...fist(f),
    near(f.thumbAcross, 0.9, 0.25), // between ring and pinky
    high(f.thumbDepth, -0.05, 0.1),
  ],
  E: (f) => [
    1 - f.straight.index,
    1 - f.straight.middle,
    1 - f.straight.ring,
    1 - f.straight.pinky,
    high(f.tipFlex.index, 1.4, 2.0), // fingertips curled down
    low(f.baseFlex.index, 1.0, 1.4), // ...but knuckles not fully bent
    low(f.baseFlex.middle, 1.0, 1.4),
    low(f.baseFlex.ring, 1.0, 1.4),
    near(f.thumbAcross, 0.45, 0.45),
    high(f.tipsHeight - f.thumbHeight, -0.05, 0.12), // tips rest ON the thumb
  ],

  // ---- Open shapes ----
  B: (f) => [
    f.straight.index,
    f.straight.middle,
    f.straight.ring,
    f.straight.pinky,
    low(f.spreadIM, 1.3, 1.8),
    low(f.spreadMR, 1.3, 1.8),
    low(f.thumbOut, 0.05, 0.3), // thumb folded in
    up(f.handDir),
  ],
  C: (f) => [
    bent(f.flex.index),
    bent(f.flex.middle),
    bent(f.flex.ring),
    bent(f.flex.pinky),
    near(f.thumbTo.indexTip, 0.85, 0.5), // a gap between thumb and fingers
  ],
  O: (f) => [
    1 - f.straight.index,
    1 - f.straight.middle,
    1 - f.straight.ring,
    1 - f.straight.pinky,
    high(f.baseFlex.index, 0.4, 0.8), // fingers rounded from the knuckle
    low(f.thumbTo.indexTip, 0.25, 0.45), // tips touch the thumb
    low(f.thumbTo.middleTip, 0.35, 0.6),
    low(f.thumbAcross, 0.35, 0.55),
  ],

  // ---- Index-finger shapes ----
  D: (f) => [
    f.straight.index,
    1 - f.straight.middle,
    f.curled.ring,
    f.curled.pinky,
    low(f.thumbTo.middleTip, 0.3, 0.55), // thumb meets middle finger
    up(f.dir.index),
  ],
  L: (f) => [
    f.straight.index,
    f.curled.middle,
    f.curled.ring,
    f.curled.pinky,
    up(f.dir.index),
    high(f.thumbOut, 0.3, 0.5),
  ],
  G: (f) => [
    f.straight.index,
    f.curled.middle,
    f.curled.ring,
    f.curled.pinky,
    sideways(f.dir.index),
    low(f.thumbAcross, 0.15, 0.4), // thumb alongside, not tucked
  ],
  Q: (f) => [
    1 - f.curled.index,
    f.curled.middle,
    f.curled.ring,
    f.curled.pinky,
    down(f.dir.index),
    down(f.dir.thumb),
  ],
  X: (f) => [
    high(f.tipFlex.index, 1.0, 1.6), // hooked at the end
    low(f.baseFlex.index, 0.8, 1.2), // but the knuckle stays up
    high(f.baseFlex.middle, 1.0, 1.4), // other fingers fisted from the knuckle (unlike E)
    f.curled.middle,
    f.curled.ring,
    f.curled.pinky,
    up(f.indexProxDir),
  ],

  // ---- Two-finger shapes: U V R K H P ----
  U: (f) => [
    ...twoUp(f),
    low(f.spreadIM, 1.3, 1.8), // together
    low(f.crossIM, -0.02, 0.06), // not crossed
    up(f.dir.index),
    low(f.thumbHeight, 0.95, 1.15),
  ],
  V: (f) => [
    ...twoUp(f),
    high(f.spreadIM, 1.5, 2.1), // spread
    up(f.dir.index),
    low(f.thumbHeight, 0.95, 1.15),
  ],
  R: (f) => [...twoUp(f), high(f.crossIM, -0.02, 0.08), up(f.dir.index)],
  K: (f) => [
    ...twoUp(f),
    up(f.dir.index),
    high(f.thumbHeight, 0.95, 1.2), // thumb raised between the fingers
    low(f.thumbTo.middlePip, 0.3, 0.6),
  ],
  H: (f) => [...twoUp(f), low(f.spreadIM, 1.3, 1.8), sideways(f.dir.index)],
  P: (f) => [
    f.straight.index,
    1 - f.curled.middle,
    f.curled.ring,
    f.curled.pinky,
    down(f.dir.middle),
    low(f.thumbTo.middlePip, 0.35, 0.65),
  ],

  // ---- Others ----
  F: (f) => [
    1 - f.straight.index,
    f.straight.middle,
    f.straight.ring,
    f.straight.pinky,
    low(f.thumbTo.indexTip, 0.25, 0.45), // index + thumb circle
  ],
  W: (f) => [
    f.straight.index,
    f.straight.middle,
    f.straight.ring,
    f.curled.pinky,
    high(f.spreadIM, 1.2, 1.6),
  ],
  I: (f) => [
    f.curled.index,
    f.curled.middle,
    f.curled.ring,
    f.straight.pinky,
    low(f.thumbOut, 0.3, 0.5),
  ],
  Y: (f) => [
    f.curled.index,
    f.curled.middle,
    f.curled.ring,
    f.straight.pinky,
    high(f.thumbOut, 0.3, 0.5),
  ],
};

function fist(f: HandFeatures): Conditions {
  return [f.curled.index, f.curled.middle, f.curled.ring, f.curled.pinky];
}

function twoUp(f: HandFeatures): Conditions {
  return [f.straight.index, f.straight.middle, f.curled.ring, f.curled.pinky];
}

/** Geometric mean with a small floor so one zero doesn't make everything exactly zero. */
function combine(conds: Conditions): number {
  let logSum = 0;
  for (const c of conds) logSum += Math.log(Math.max(0.02, Math.min(1, c)));
  return Math.exp(logSum / conds.length);
}

/** Score every static letter, best first. */
export function scoreLetters(f: HandFeatures): Prediction[] {
  return Object.entries(LETTER_RULES)
    .map(([label, rule]) => ({ label, score: combine(rule(f)) }))
    .sort((a, b) => b.score - a.score);
}
