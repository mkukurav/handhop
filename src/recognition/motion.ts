/**
 * Motion signs: J, Z, and the basic word signs.
 *
 * We keep the last ~2 seconds of hand positions and handshapes, then each
 * detector looks for its pattern in that history:
 *   J      — pinky-only hand; pinky tip goes down, then hooks sideways
 *   Z      — index-only hand; index tip draws across, diagonally back-and-down, across
 *   yes    — fist nodding up and down
 *   no     — index + middle snapping shut onto the thumb
 *   hello  — flat hand starting high (forehead), moving out sideways
 *   thank you — flat hand moving forward/down from the chin
 *   please — flat hand rubbing a circle
 *   sorry  — fist rubbing a circle
 *
 * There's no face tracking yet, so "forehead"/"chin" are approximated by
 * height in the camera frame. All distances are in palm units.
 *
 * Each detector only looks at the latest stretch of frames where the hand is
 * in the sign's handshape (`shapeRun`). Whatever the hand did before that,
 * like being raised into place, can't spoil the match.
 */
import type { HandFeatures } from './features';
import { imagePoints } from './features';
import { dist, high, low, median, wrapAngle } from './math';
import { type HandFrame, LM } from './types';

interface P2 {
  x: number;
  y: number;
}

export interface MotionSample {
  t: number;
  /** Aspect-corrected image coordinates, y DOWN. */
  wrist: P2;
  knuckle: P2;
  indexTip: P2;
  pinkyTip: P2;
  palm: number;
  shape: ShapeMemberships;
  /** Thumb tip to the nearer of index/middle tips (palm units). */
  pinch: number;
}

export interface ShapeMemberships {
  /** Four fingers straight (B, open hand). */
  flat: number;
  /** Four fingers curled (A, S). */
  fist: number;
  /** Only the index finger up (1 / Z). */
  point: number;
  /** Only the pinky up (I / J). */
  pinky: number;
  /** Index + middle up (U / V / no). */
  twoUp: number;
  /** Ring + pinky curled (the "no" handshape, open or closed). */
  ringPinkyDown: number;
}

export function shapeMemberships(f: HandFeatures): ShapeMemberships {
  // Looser than the static-letter thresholds: a relaxed "flat" hand has a
  // little bend in every finger, and moving hands blur the landmarks.
  const up = (n: keyof HandFeatures['flex']) => low(f.flex[n], 0.9, 1.6);
  const down = (n: keyof HandFeatures['flex']) => high(f.flex[n], 1.5, 2.2);
  return {
    flat: Math.min(up('index'), up('middle'), up('ring'), up('pinky')),
    fist: Math.min(down('index'), down('middle'), down('ring'), down('pinky')),
    point: Math.min(up('index'), down('middle'), down('ring'), down('pinky')),
    pinky: Math.min(up('pinky'), down('index'), down('middle'), down('ring')),
    twoUp: Math.min(up('index'), up('middle'), down('ring'), down('pinky')),
    ringPinkyDown: Math.min(down('ring'), down('pinky')),
  };
}

/**
 * Palm length on screen, corrected for tilt. When the hand tips toward the
 * camera the wrist→knuckle line shrinks on screen, but the knuckle span
 * doesn't (and vice versa), so we take whichever gives the larger estimate.
 */
function palmOnScreen(frame: HandFrame, img: { x: number; y: number }[]): number {
  const w = frame.world;
  const d2 = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  const palmImg = d2(img[LM.WRIST], img[LM.MIDDLE_MCP]);
  const spanImg = d2(img[LM.INDEX_MCP], img[LM.PINKY_MCP]);
  const palmW = dist(w[LM.WRIST], w[LM.MIDDLE_MCP]) || 1e-6;
  const spanW = dist(w[LM.INDEX_MCP], w[LM.PINKY_MCP]) || 1e-6;
  return Math.max(palmImg, (spanImg * palmW) / spanW) || 1e-6;
}

export function makeSample(frame: HandFrame, f: HandFeatures): MotionSample {
  const img = imagePoints(frame);
  const p = (i: number) => ({ x: img[i].x, y: img[i].y });
  return {
    t: frame.t,
    wrist: p(LM.WRIST),
    knuckle: p(LM.MIDDLE_MCP),
    indexTip: p(LM.INDEX_TIP),
    pinkyTip: p(LM.PINKY_TIP),
    palm: palmOnScreen(frame, img),
    shape: shapeMemberships(f),
    pinch: Math.min(f.thumbTo.indexTip, f.thumbTo.middleTip),
  };
}

// ---------------------------------------------------------------------------
// Detectors
// ---------------------------------------------------------------------------

type Detector = (s: MotionSample[]) => boolean;

const frac = (s: MotionSample[], pred: (x: MotionSample) => boolean) =>
  s.filter(pred).length / Math.max(1, s.length);

/**
 * Track of one point, in palm units, lightly smoothed so landmark jitter
 * doesn't look like movement.
 */
function track(s: MotionSample[], pick: (x: MotionSample) => P2): P2[] {
  const palm = median(s.map((x) => x.palm)) || 1;
  const raw = s.map((x) => {
    const p = pick(x);
    return { x: p.x / palm, y: p.y / palm };
  });
  return raw.map((_, i) => {
    const a = raw[Math.max(0, i - 1)];
    const b = raw[i];
    const c = raw[Math.min(raw.length - 1, i + 1)];
    return { x: (a.x + 2 * b.x + c.x) / 4, y: (a.y + 2 * b.y + c.y) / 4 };
  });
}

/** A frame counts as "in the handshape" above this membership. */
const IN_SHAPE = 0.4;
/** Short dropouts (blur, a bad frame) inside a run are forgiven. */
const SHAPE_GAP_MS = 350;

/**
 * The latest stretch of samples where the hand is in `shape`. Brief dropouts
 * are allowed; a longer one ends the run. Empty if the hand isn't in the
 * shape now (or wasn't within the last SHAPE_GAP_MS).
 */
export function shapeRun(s: MotionSample[], shape: keyof ShapeMemberships): MotionSample[] {
  let start = -1;
  let lastIn = -1;
  for (let i = s.length - 1; i >= 0; i--) {
    if (s[i].shape[shape] <= IN_SHAPE) {
      const since = lastIn >= 0 ? s[lastIn].t : s[s.length - 1].t;
      if (since - s[i].t > SHAPE_GAP_MS) break;
      continue;
    }
    if (lastIn < 0 && s[s.length - 1].t - s[i].t > SHAPE_GAP_MS) return [];
    lastIn = i;
    start = i;
  }
  if (start < 0) return [];
  const run = s.slice(start);
  return frac(run, (x) => x.shape[shape] > IN_SHAPE) >= 0.7 ? run : [];
}

/**
 * Split a path into strokes wherever the horizontal direction reverses by
 * more than `hyst`. Returns each stroke's displacement.
 */
export function strokesByX(P: P2[], hyst: number): P2[] {
  if (P.length < 2) return [];
  const turns: P2[] = [P[0]];
  let dir = 0;
  let ext = P[0];
  for (let i = 1; i < P.length; i++) {
    const p = P[i];
    if (dir === 0) {
      if (Math.abs(p.x - P[0].x) > hyst) {
        dir = Math.sign(p.x - P[0].x);
        ext = p;
      }
    } else if ((p.x - ext.x) * dir >= 0) {
      ext = p;
    } else if (Math.abs(p.x - ext.x) > hyst) {
      turns.push(ext);
      dir = -dir;
      ext = p;
    }
  }
  turns.push(P[P.length - 1]);
  const strokes: P2[] = [];
  for (let i = 1; i < turns.length; i++) {
    strokes.push({ x: turns[i].x - turns[i - 1].x, y: turns[i].y - turns[i - 1].y });
  }
  return strokes;
}

/** Number of up/down direction changes larger than `hyst`. */
export function countReversals(ys: number[], hyst: number): number {
  let dir = 0;
  let ext = ys[0];
  let n = 0;
  for (const y of ys) {
    if (dir === 0) {
      if (Math.abs(y - ys[0]) > hyst) {
        dir = Math.sign(y - ys[0]);
        ext = y;
      }
    } else if ((y - ext) * dir >= 0) {
      ext = y;
    } else if (Math.abs(y - ext) > hyst) {
      n++;
      dir = -dir;
      ext = y;
    }
  }
  return n;
}

/** The biggest displacement that ends at the latest point. */
function moveToEnd(P: P2[]): { dx: number; dy: number; from: number } {
  const end = P[P.length - 1];
  let best = { dx: 0, dy: 0, from: P.length - 1 };
  let bestD = 0;
  P.forEach((p, i) => {
    const d = Math.hypot(end.x - p.x, end.y - p.y);
    if (d > bestD) {
      bestD = d;
      best = { dx: end.x - p.x, dy: end.y - p.y, from: i };
    }
  });
  return best;
}

/** Total signed turning of a path in radians (±2π for one full circle). */
export function totalTurning(P: P2[], step: number): number {
  // Resample so jitter between near-identical points doesn't count as turning.
  const pts: P2[] = [P[0]];
  for (const p of P) {
    const last = pts[pts.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) >= step) pts.push(p);
  }
  let total = 0;
  for (let i = 2; i < pts.length; i++) {
    const a1 = Math.atan2(pts[i - 1].y - pts[i - 2].y, pts[i - 1].x - pts[i - 2].x);
    const a2 = Math.atan2(pts[i].y - pts[i - 1].y, pts[i].x - pts[i - 1].x);
    total += wrapAngle(a2 - a1);
  }
  return total;
}

function isCircle(P: P2[]): boolean {
  const xs = P.map((p) => p.x);
  const ys = P.map((p) => p.y);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  if (w < 0.3 || h < 0.3) return false;
  return Math.abs(totalTurning(P, 0.08)) >= 1.25 * Math.PI;
}

/**
 * Indices where the horizontal direction reverses by more than `hyst`
 * (the corners of a Z). Only confirmed corners are returned.
 */
function xCorners(P: P2[], hyst: number): number[] {
  const out: number[] = [];
  let dir = 0;
  let ext = 0;
  for (let i = 1; i < P.length; i++) {
    const dx = P[i].x - P[ext].x;
    if (dir === 0) {
      if (Math.abs(P[i].x - P[0].x) > hyst) {
        dir = Math.sign(P[i].x - P[0].x);
        ext = i;
      }
    } else if (dx * dir >= 0) {
      ext = i;
    } else if (Math.abs(dx) > hyst) {
      out.push(ext);
      dir = -dir;
      ext = i;
    }
  }
  return out;
}

/**
 * Z: across, diagonally back-and-down, across again. We find the two corners
 * of the diagonal, then check there's a mostly-level stroke of enough length
 * just before the first corner and just after the second. Anything before
 * the top stroke (like raising the hand) is ignored.
 */
function detectZ(s: MotionSample[]): boolean {
  const run = shapeRun(s, 'point');
  if (run.length < 10) return false;
  const P = track(run, (x) => x.indexTip);
  const corners = xCorners(P, 0.2);
  const STROKE = 0.4;
  const level = (dx: number, dy: number) => Math.abs(dy) <= Math.max(0.3, 0.7 * Math.abs(dx));
  for (let n = 0; n + 1 < corners.length; n++) {
    const i1 = corners[n];
    const i2 = corners[n + 1];
    const t1 = P[i1];
    const t2 = P[i2];
    const diag = { x: t2.x - t1.x, y: t2.y - t1.y };
    if (Math.abs(diag.x) < 0.3 || diag.y < 0.3) continue; // the diagonal goes down
    const across = -Math.sign(diag.x); // top and bottom strokes go the other way
    // Top stroke: nearest earlier point far enough back along x.
    const floor = n > 0 ? corners[n - 1] : 0;
    let top = false;
    for (let a = i1 - 1; a >= floor; a--) {
      const dx = t1.x - P[a].x;
      if (dx * across >= STROKE) {
        top = level(dx, t1.y - P[a].y);
        break;
      }
    }
    if (!top) continue;
    // Bottom stroke: first later point far enough along x.
    for (let c = i2 + 1; c < P.length; c++) {
      const dx = P[c].x - t2.x;
      if (dx * across >= STROKE) {
        if (level(dx, P[c].y - t2.y)) return true;
        break;
      }
    }
  }
  return false;
}

/**
 * J: the pinky tip goes down, then hooks sideways. Most of a J is a wrist
 * twist, so the drop can be short. Either hand, either hook direction.
 */
function detectJ(s: MotionSample[]): boolean {
  const run = shapeRun(s, 'pinky');
  if (run.length < 8) return false;
  const P = track(run, (x) => x.pinkyTip);
  let top = 0;
  for (let k = 1; k < P.length - 1; k++) {
    if (P[k].y < P[top].y) {
      top = k;
      continue;
    }
    const descent = P[k].y - P[top].y;
    if (descent < 0.3) continue;
    if (Math.abs(P[k].x - P[top].x) > 1.2 * descent) continue; // the stem is mostly downward
    let hook = 0;
    for (let i = k + 1; i < P.length; i++) {
      if (P[i].y > P[k].y + 0.15) break; // still going down, so k isn't the bottom yet
      hook = Math.max(hook, Math.abs(P[i].x - P[k].x));
    }
    if (hook >= 0.2) return true;
  }
  return false;
}

export const MOTION_DETECTORS: Record<string, Detector> = {
  Z: detectZ,
  J: detectJ,

  yes: (s) => {
    const run = shapeRun(s, 'fist');
    if (run.length < 10) return false;
    const P = track(run, (x) => x.knuckle);
    const ys = P.map((p) => p.y);
    const xs = P.map((p) => p.x);
    const yRange = Math.max(...ys) - Math.min(...ys);
    const xRange = Math.max(...xs) - Math.min(...xs);
    return countReversals(ys, 0.15) >= 2 && yRange >= 0.25 && xRange < yRange;
  },

  no: (s) => {
    if (s.length < 6 || frac(s, (x) => x.shape.ringPinkyDown > 0.5) < 0.6) return false;
    let open = false;
    for (const x of s) {
      if (x.pinch > 0.7 && x.shape.twoUp > 0.3) open = true;
      else if (x.pinch < 0.35 && open) return true; // snapped shut
    }
    return false;
  },

  hello: (s) => {
    const run = shapeRun(s, 'flat');
    if (run.length < 8) return false;
    const m = moveToEnd(track(run, (x) => x.knuckle));
    const startY = run[m.from].knuckle.y; // 0 = top of the camera frame
    return Math.abs(m.dx) >= 0.7 && Math.abs(m.dx) >= 0.9 * Math.abs(m.dy) && startY < 0.65;
  },

  thank_you: (s) => {
    const run = shapeRun(s, 'flat');
    if (run.length < 8) return false;
    const m = moveToEnd(track(run, (x) => x.knuckle));
    const grew = run[run.length - 1].palm / run[m.from].palm; // > 1 when moving toward the camera
    const forwardAndDown = m.dy >= 0.2 && grew >= 1.15;
    const down = m.dy >= 0.4;
    return (down || forwardAndDown) && m.dy > 0.8 * Math.abs(m.dx);
  },

  please: (s) => {
    const run = shapeRun(s, 'flat');
    return run.length >= 10 && isCircle(track(run, (x) => x.knuckle));
  },

  sorry: (s) => {
    const run = shapeRun(s, 'fist');
    return run.length >= 10 && isCircle(track(run, (x) => x.knuckle));
  },
};

/** Which landmark each motion sign is drawn with (for the on-camera trail). */
export const MOTION_LANDMARK: Record<string, number> = {
  J: LM.PINKY_TIP,
  Z: LM.INDEX_TIP,
  yes: LM.MIDDLE_MCP,
  no: LM.INDEX_TIP,
  hello: LM.MIDDLE_MCP,
  thank_you: LM.MIDDLE_MCP,
  please: LM.MIDDLE_MCP,
  sorry: LM.MIDDLE_MCP,
};

/** The handshape each motion sign starts from, so the UI can say "good, now move". */
export const MOTION_START_SHAPE: Record<string, keyof ShapeMemberships> = {
  J: 'pinky',
  Z: 'point',
  yes: 'fist',
  no: 'twoUp',
  hello: 'flat',
  thank_you: 'flat',
  please: 'flat',
  sorry: 'fist',
};

const WINDOW_MS = 2500;
/** If the hand disappears for this long, forget the motion so far. */
const LOST_HAND_MS = 500;

export class MotionTracker {
  private samples: MotionSample[] = [];
  private lastSeen = 0;

  push(sample: MotionSample) {
    this.samples.push(sample);
    this.lastSeen = sample.t;
    const cutoff = sample.t - WINDOW_MS;
    while (this.samples.length && this.samples[0].t < cutoff) this.samples.shift();
  }

  noHand(now: number) {
    if (now - this.lastSeen > LOST_HAND_MS) this.samples = [];
  }

  clear() {
    this.samples = [];
  }

  /** Run detectors (all of them, or just `only`). Returns the ids that fired. */
  detect(only?: string[]): string[] {
    if (this.samples.length < 6) return [];
    const ids = only ?? Object.keys(MOTION_DETECTORS);
    const fired = ids.filter((id) => MOTION_DETECTORS[id]?.(this.samples));
    if (fired.length) this.clear(); // don't fire twice for the same movement
    return fired;
  }
}
