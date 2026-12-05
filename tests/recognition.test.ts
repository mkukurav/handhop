import { describe, expect, it } from 'vitest';
import { computeFeatures } from '../src/recognition/features';
import { KnnModel, knnFeatures } from '../src/recognition/knn';
import { TargetMatcher } from '../src/recognition/matcher';
import { countReversals, MOTION_DETECTORS, makeSample, strokesByX, totalTurning } from '../src/recognition/motion';
import type { RecognitionResult } from '../src/recognition/recognizer';
import { getSign, STATIC_LETTER_IDS } from '../src/recognition/signs';
import { scoreLetters } from '../src/recognition/staticRules';
import { curled, type HandPose, makeHand, POSES, straight, THUMB } from './syntheticHand';

describe('features', () => {
  it('sees straight fingers on an open hand', () => {
    const f = computeFeatures(makeHand(POSES.B));
    for (const n of ['index', 'middle', 'ring', 'pinky'] as const) {
      expect(f.straight[n]).toBeGreaterThan(0.9);
      expect(f.curled[n]).toBeLessThan(0.1);
    }
    expect(f.handDir.y).toBeGreaterThan(0.9); // pointing up on screen
  });

  it('sees curled fingers in a fist', () => {
    const f = computeFeatures(makeHand(POSES.A));
    for (const n of ['index', 'middle', 'ring', 'pinky'] as const) expect(f.curled[n]).toBeGreaterThan(0.9);
  });

  it('measures thumb position the same way for left and right hands', () => {
    const right = makeHand(POSES.L);
    const left = { ...right, world: right.world.map((p) => ({ ...p, x: -p.x })), image: right.image.map((p) => ({ ...p, x: 1 - p.x })) };
    const fr = computeFeatures(right);
    const fl = computeFeatures(left);
    expect(fl.thumbOut).toBeCloseTo(fr.thumbOut, 5);
    expect(fl.thumbAcross).toBeCloseTo(fr.thumbAcross, 5);
  });

  it('detects crossed index and middle fingers', () => {
    const u = computeFeatures(makeHand(POSES.U));
    const r = computeFeatures(makeHand({ ...POSES.U, index: straight(-0.25), middle: straight(0.25) }));
    expect(u.crossIM).toBeLessThan(0);
    expect(r.crossIM).toBeGreaterThan(0);
  });
});

describe('rule-based letters', () => {
  for (const letter of STATIC_LETTER_IDS) {
    it(`recognises a synthetic ${letter}`, () => {
      const preds = scoreLetters(computeFeatures(makeHand(POSES[letter])));
      expect(preds[0].label, JSON.stringify(preds.slice(0, 3))).toBe(letter);
      expect(preds[0].score).toBeGreaterThan(0.55);
    });
  }

  it('recognises R when the fingers cross', () => {
    const preds = scoreLetters(computeFeatures(makeHand({ ...POSES.U, index: straight(-0.25), middle: straight(0.25) })));
    expect(preds[0].label).toBe('R');
  });
});

// ---------------------------------------------------------------------------

/** Generate frames of a hand moving along a path. path(u) gives image (x, y) for u in 0..1. */
function motion(pose: HandPose, path: (u: number) => { x: number; y: number }, ms = 1200, fps = 30) {
  const n = Math.round((ms / 1000) * fps);
  return Array.from({ length: n }, (_, i) => {
    const frame = makeHand(pose, { t: (i * 1000) / fps, at: path(i / (n - 1)) });
    return makeSample(frame, computeFeatures(frame));
  });
}

/** Polyline through points, u in 0..1 spread evenly by segment. */
function polyline(pts: [number, number][]) {
  return (u: number) => {
    const segs = pts.length - 1;
    const i = Math.min(segs - 1, Math.floor(u * segs));
    const k = u * segs - i;
    return { x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, y: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k };
  };
}

const flat: HandPose = POSES.B;
const fistPose: HandPose = { index: curled(), middle: curled(), ring: curled(), pinky: curled(), thumb: THUMB.across };

describe('motion helpers', () => {
  it('splits a zig-zag into strokes', () => {
    const s = strokesByX(
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 0, y: 1 },
        { x: 1, y: 1 },
      ],
      0.2,
    );
    expect(s.map((p) => Math.sign(p.x))).toEqual([1, -1, 1]);
  });
  it('counts reversals', () => {
    expect(countReversals([0, 1, 0, 1, 0], 0.3)).toBe(3);
    expect(countReversals([0, 0.1, 0, 0.1], 0.3)).toBe(0);
  });
  it('measures a full circle as ~2π of turning', () => {
    const pts = Array.from({ length: 60 }, (_, i) => ({ x: Math.cos((i / 59) * 2 * Math.PI), y: Math.sin((i / 59) * 2 * Math.PI) }));
    expect(Math.abs(totalTurning(pts, 0.05))).toBeGreaterThan(1.8 * Math.PI);
  });
});

describe('motion signs', () => {
  const still = (pose: HandPose) => motion(pose, () => ({ x: 0.5, y: 0.5 }));

  it('Z: index draws a Z', () => {
    const z = polyline([
      [0.4, 0.4],
      [0.6, 0.4],
      [0.4, 0.55],
      [0.6, 0.55],
    ]);
    expect(MOTION_DETECTORS.Z(motion(POSES.point, z))).toBe(true);
    expect(MOTION_DETECTORS.Z(still(POSES.point))).toBe(false);
    expect(MOTION_DETECTORS.Z(motion(flat, z))).toBe(false); // wrong handshape
  });

  it('J: pinky goes down then hooks', () => {
    const j = polyline([
      [0.5, 0.4],
      [0.5, 0.55],
      [0.42, 0.52],
    ]);
    expect(MOTION_DETECTORS.J(motion(POSES.I, j))).toBe(true);
    expect(MOTION_DETECTORS.J(still(POSES.I))).toBe(false);
  });

  it('please / sorry: circles with a flat hand vs a fist', () => {
    const circle = (u: number) => ({ x: 0.5 + 0.08 * Math.cos(u * 2 * Math.PI), y: 0.6 + 0.08 * Math.sin(u * 2 * Math.PI) });
    expect(MOTION_DETECTORS.please(motion(flat, circle))).toBe(true);
    expect(MOTION_DETECTORS.sorry(motion(flat, circle))).toBe(false);
    expect(MOTION_DETECTORS.sorry(motion(fistPose, circle))).toBe(true);
    expect(MOTION_DETECTORS.please(still(flat))).toBe(false);
  });

  it('yes: fist nods', () => {
    const nod = (u: number) => ({ x: 0.5, y: 0.5 + 0.06 * Math.sin(u * 4 * Math.PI) });
    expect(MOTION_DETECTORS.yes(motion(fistPose, nod))).toBe(true);
    expect(MOTION_DETECTORS.yes(still(fistPose))).toBe(false);
  });

  it('hello: flat hand moves out sideways from up high', () => {
    const out = polyline([
      [0.45, 0.35],
      [0.7, 0.33],
    ]);
    expect(MOTION_DETECTORS.hello(motion(flat, out))).toBe(true);
    expect(MOTION_DETECTORS.thank_you(motion(flat, out))).toBe(false);
  });

  it('thank you: flat hand moves down', () => {
    const down = polyline([
      [0.5, 0.4],
      [0.52, 0.6],
    ]);
    expect(MOTION_DETECTORS.thank_you(motion(flat, down))).toBe(true);
    expect(MOTION_DETECTORS.hello(motion(flat, down))).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe('k-NN', () => {
  it('learns two letters from examples', () => {
    const m = new KnnModel();
    m.save = () => {}; // no localStorage in tests
    const jitter = (pose: HandPose, i: number) => makeHand(pose, { at: { x: 0.4 + i * 0.01, y: 0.5 } });
    for (let i = 0; i < 10; i++) {
      for (const L of ['B', 'A']) {
        const fr = jitter(POSES[L], i);
        m.add(L, knnFeatures(fr, computeFeatures(fr)));
      }
    }
    const probe = makeHand(POSES.A);
    expect(m.predict(knnFeatures(probe, computeFeatures(probe)))[0].label).toBe('A');
    expect(m.counts()).toEqual({ B: 10, A: 10 });
  });
});

describe('matcher', () => {
  const result = (label: string | null, score = 0.9, motionIds: string[] = []): RecognitionResult => ({
    hand: true,
    features: null,
    rules: [],
    knn: [],
    best: label ? [{ label, score }] : [],
    source: 'rules',
    motion: motionIds,
  });

  it('needs the static sign held for holdMs', () => {
    const m = new TargetMatcher(300, 0.5);
    m.setTarget(getSign('B'));
    expect(m.update(result('B'), 0).status).toBe('holding');
    expect(m.update(result('B'), 200).status).toBe('holding');
    expect(m.update(result('B'), 310).status).toBe('matched');
  });

  it('resets the hold when the sign changes', () => {
    const m = new TargetMatcher(300, 0.5);
    m.setTarget(getSign('B'));
    m.update(result('B'), 0);
    m.update(result('A'), 200);
    expect(m.update(result('B'), 400).status).toBe('holding');
    expect(m.update(result('B'), 650).status).toBe('holding');
    expect(m.update(result('B'), 710).status).toBe('matched');
  });

  it('ignores low-confidence guesses and reports a confidently wrong sign', () => {
    const m = new TargetMatcher(300, 0.5);
    m.setTarget(getSign('B'));
    expect(m.update(result('B', 0.3), 0).status).toBe('trying');
    m.update(result('A'), 100);
    expect(m.update(result('A'), 1500).status).toBe('wrong');
  });

  it('matches motion signs when their detector fires', () => {
    const m = new TargetMatcher(300, 0.5);
    m.setTarget(getSign('J'));
    expect(m.update(result(null), 0).status).toBe('trying');
    expect(m.update(result(null, 0, ['J']), 10).status).toBe('matched');
  });
});

// ---------------------------------------------------------------------------
// Motion signs the way people actually make them: the hand gets raised into
// place first, the "flat" hand is relaxed, and the handshape forms late.

/** Join motion clips end to end in time. */
function seq(...clips: ReturnType<typeof motion>[]) {
  const out: ReturnType<typeof motion> = [];
  let t0 = 0;
  for (const c of clips) {
    for (const s of c) out.push({ ...s, t: s.t + t0 });
    t0 = out[out.length - 1].t + 33;
  }
  return out;
}

/** A natural, slightly bent open hand (fingers not ruler-straight). */
const relaxed = { bend: [0.35, 0.4, 0.25] as [number, number, number] };
const relaxedFlat: HandPose = { ...POSES.B, index: relaxed, middle: relaxed, ring: relaxed, pinky: relaxed };

describe('motion signs in realistic conditions', () => {
  const zPath: [number, number][] = [
    [0.4, 0.4],
    [0.6, 0.4],
    [0.4, 0.55],
    [0.6, 0.55],
  ];

  it('Z still counts after raising the hand into place', () => {
    const raise = motion(POSES.point, polyline([[0.33, 0.85], [0.4, 0.4]]), 500);
    const z = motion(POSES.point, polyline(zPath), 1100);
    expect(MOTION_DETECTORS.Z(seq(raise, z))).toBe(true);
  });

  it('Z needs all three strokes', () => {
    const half = motion(POSES.point, polyline(zPath.slice(0, 3)), 900);
    expect(MOTION_DETECTORS.Z(half)).toBe(false);
  });

  it('J still counts after raising the hand into place', () => {
    const raise = motion(POSES.I, polyline([[0.5, 0.85], [0.5, 0.4]]), 500);
    const j = motion(POSES.I, polyline([[0.5, 0.4], [0.5, 0.55], [0.42, 0.52]]), 900);
    expect(MOTION_DETECTORS.J(seq(raise, j))).toBe(true);
  });

  it('J is not just lowering the hand', () => {
    expect(MOTION_DETECTORS.J(motion(POSES.I, polyline([[0.5, 0.4], [0.5, 0.6]]), 900))).toBe(false);
  });

  it('word signs work with a relaxed flat hand', () => {
    const circle = (u: number) => ({ x: 0.5 + 0.08 * Math.cos(u * 2 * Math.PI), y: 0.6 + 0.08 * Math.sin(u * 2 * Math.PI) });
    expect(MOTION_DETECTORS.please(motion(relaxedFlat, circle))).toBe(true);
    expect(MOTION_DETECTORS.thank_you(motion(relaxedFlat, polyline([[0.5, 0.4], [0.52, 0.6]])))).toBe(true);
    expect(MOTION_DETECTORS.hello(motion(relaxedFlat, polyline([[0.45, 0.35], [0.7, 0.33]])))).toBe(true);
  });

  it('word signs count when the handshape forms partway through', () => {
    const wait = motion(fistPose, () => ({ x: 0.45, y: 0.35 }), 1000);
    const out = motion(flat, polyline([[0.45, 0.35], [0.7, 0.33]]), 700);
    expect(MOTION_DETECTORS.hello(seq(wait, out))).toBe(true);
  });

  it('a smaller, quicker circle still counts for please', () => {
    const circle = (u: number) => ({ x: 0.5 + 0.045 * Math.cos(u * 2 * Math.PI), y: 0.6 + 0.045 * Math.sin(u * 2 * Math.PI) });
    expect(MOTION_DETECTORS.please(motion(relaxedFlat, circle, 900))).toBe(true);
  });
});

describe('easter egg', () => {
  it('spots a middle finger and nothing else', async () => {
    const { middleFingerScore } = await import('../src/recognition/easterEgg');
    const bird: HandPose = { ...fistPose, middle: straight() };
    expect(middleFingerScore(computeFeatures(makeHand(bird)))).toBeGreaterThan(0.6);
    for (const pose of [POSES.B, POSES.point, fistPose, POSES.U, POSES.I])
      expect(middleFingerScore(computeFeatures(makeHand(pose)))).toBeLessThan(0.6);
  });

  it('flips once after a short hold, then cools down', async () => {
    const { FlipTrigger } = await import('../src/recognition/easterEgg');
    const trig = new FlipTrigger(350, 2000);
    expect(trig.update(true, 0)).toBe(false);
    expect(trig.update(true, 400)).toBe(true);
    expect(trig.update(true, 800)).toBe(false); // still holding: no repeat
    expect(trig.update(true, 1300)).toBe(false); // cooling down
    expect(trig.update(false, 2500)).toBe(false);
    expect(trig.update(true, 2600)).toBe(false);
    expect(trig.update(true, 3000)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// "Wrong" feedback judged from what the learner does with their hand.

describe('matcher wrong feedback', () => {
  const FRAME_MS = 33;
  /** A recognition result for a real synthetic frame, with the recogniser seeing `label`. */
  const live = (pose: HandPose, t: number, at: { x: number; y: number }, label: string | null, score = 0.9): RecognitionResult => {
    const frame = makeHand(pose, { t, at });
    return {
      hand: true,
      features: computeFeatures(frame),
      rules: [],
      knn: [],
      best: label ? [{ label, score }] : [],
      source: 'rules',
      motion: [],
      frame,
    };
  };
  const still = { x: 0.5, y: 0.6 };

  it('flags a static sign held still that is not the target', () => {
    const m = new TargetMatcher(600, 0.5);
    m.setTarget(getSign('B'));
    const statuses: [number, string][] = [];
    for (let t = 0; t <= 1600; t += FRAME_MS) statuses.push([t, m.update(live(POSES.A, t, still, 'A'), t).status]);
    expect(statuses.filter(([t]) => t < 900).every(([, s]) => s === 'trying')).toBe(true);
    expect(statuses.at(-1)![1]).toBe('wrong');
  });

  it('flags it even when the recogniser is unsure what the hand is', () => {
    const m = new TargetMatcher(600, 0.5);
    m.setTarget(getSign('B'));
    let last = '';
    // Best guess flickers between letters and is often below the threshold.
    for (let t = 0; t <= 1600; t += FRAME_MS) last = m.update(live(POSES.A, t, still, ['S', 'T', null][(t / FRAME_MS) % 3 | 0], 0.6), t).status;
    expect(last).toBe('wrong');
  });

  it('does not flag a hand that is still moving into position', () => {
    const m = new TargetMatcher(600, 0.5);
    m.setTarget(getSign('B'));
    for (let t = 0; t <= 2000; t += FRAME_MS) {
      const at = { x: 0.3 + 0.2 * Math.sin(t / 150), y: 0.6 };
      expect(m.update(live(POSES.A, t, at, 'A'), t).status).not.toBe('wrong');
    }
  });

  it('does not flag the target sign while it is being held', () => {
    const m = new TargetMatcher(600, 0.5);
    m.setTarget(getSign('B'));
    for (let t = 0; t < 590; t += FRAME_MS) expect(m.update(live(POSES.B, t, still, 'B'), t).status).toBe('holding');
  });

  it('flags a motion sign whose movement ends without matching, once per attempt', () => {
    const m = new TargetMatcher(600, 0.5);
    m.setTarget(getSign('hello'));
    const flat = POSES.B;
    const wrongs: number[] = [];
    const run = (from: number, to: number, pos: (t: number) => { x: number; y: number }) => {
      for (let t = from; t < to; t += FRAME_MS) if (m.update(live(flat, t, pos(t), null), t).status === 'wrong') wrongs.push(t);
    };
    run(0, 700, () => ({ x: 0.3, y: 0.6 })); // raise hand, hold
    run(700, 1300, (t) => ({ x: 0.3 + (0.4 * (t - 700)) / 600, y: 0.6 })); // sweep across (~2.7 palm lengths)
    run(1300, 2600, () => ({ x: 0.7, y: 0.6 })); // rest
    expect(wrongs.length).toBe(1);
    expect(wrongs[0]).toBeGreaterThan(1300);
  });

  it('does not flag a motion sign while waiting in its starting handshape', () => {
    const m = new TargetMatcher(600, 0.5);
    m.setTarget(getSign('hello'));
    for (let t = 0; t <= 3000; t += FRAME_MS) expect(m.update(live(POSES.B, t, still, null), t).status).not.toBe('wrong');
  });

  it('flags a motion sign held still in the wrong starting handshape', () => {
    const m = new TargetMatcher(600, 0.5);
    m.setTarget(getSign('hello'));
    let wrongs = 0;
    for (let t = 0; t <= 3000; t += FRAME_MS) if (m.update(live(POSES.A, t, still, null), t).status === 'wrong') wrongs++;
    expect(wrongs).toBe(1);
  });
});
