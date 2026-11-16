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
 */
import type { HandFeatures } from './features';
import { imagePoints } from './features';
import { median, wrapAngle } from './math';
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
  const s = f.straight;
  const c = f.curled;
  return {
    flat: Math.min(s.index, s.middle, s.ring, s.pinky),
    fist: Math.min(c.index, c.middle, c.ring, c.pinky),
    point: Math.min(s.index, c.middle, c.ring, c.pinky),
    pinky: Math.min(s.pinky, c.index, c.middle, c.ring),
    twoUp: Math.min(s.index, s.middle, c.ring, c.pinky),
    ringPinkyDown: Math.min(c.ring, c.pinky),
  };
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
    palm: f.palmSizeImage,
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

/** Track of one point, in palm units. */
function track(s: MotionSample[], pick: (x: MotionSample) => P2): P2[] {
  const palm = median(s.map((x) => x.palm)) || 1;
  return s.map((x) => {
    const p = pick(x);
    return { x: p.x / palm, y: p.y / palm };
  });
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
  if (w < 0.35 || h < 0.35) return false;
  return Math.abs(totalTurning(P, 0.1)) >= 1.5 * Math.PI;
}

export const MOTION_DETECTORS: Record<string, Detector> = {
  Z: (s) => {
    if (s.length < 10 || frac(s, (x) => x.shape.point > 0.5) < 0.6) return false;
    const strokes = strokesByX(track(s, (x) => x.indexTip), 0.25);
    for (let i = 0; i + 2 < strokes.length; i++) {
      const [a, b, c] = [strokes[i], strokes[i + 1], strokes[i + 2]];
      if (Math.abs(a.x) < 0.5 || Math.abs(b.x) < 0.35 || Math.abs(c.x) < 0.5) continue;
      if (b.y < 0.35) continue; // the diagonal goes down
      if (Math.abs(a.y) > Math.abs(a.x) * 0.8) continue; // top stroke mostly horizontal
      if (Math.abs(c.y) > Math.abs(c.x) * 0.8) continue; // bottom stroke mostly horizontal
      return true;
    }
    return false;
  },

  J: (s) => {
    if (s.length < 8 || frac(s, (x) => x.shape.pinky > 0.4) < 0.5) return false;
    const P = track(s, (x) => x.pinkyTip);
    // Lowest point = bottom of the J.
    let k = 0;
    P.forEach((p, i) => {
      if (p.y > P[k].y) k = i;
    });
    if (k < 3 || k > P.length - 3) return false;
    let top = 0;
    for (let i = 0; i <= k; i++) if (P[i].y < P[top].y) top = i;
    const descent = P[k].y - P[top].y;
    const drift = Math.abs(P[k].x - P[top].x);
    let hook = 0;
    for (let i = k; i < P.length; i++) hook = Math.max(hook, Math.abs(P[i].x - P[k].x));
    return descent >= 0.4 && drift < descent && hook >= 0.2;
  },

  yes: (s) => {
    if (s.length < 10 || frac(s, (x) => x.shape.fist > 0.5) < 0.6) return false;
    const P = track(s, (x) => x.knuckle);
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
    if (s.length < 8 || frac(s, (x) => x.shape.flat > 0.5) < 0.6) return false;
    const m = moveToEnd(track(s, (x) => x.knuckle));
    const startY = s[m.from].knuckle.y; // 0 = top of the camera frame
    return Math.abs(m.dx) >= 0.9 && Math.abs(m.dx) > 1.3 * Math.abs(m.dy) && startY < 0.6;
  },

  thank_you: (s) => {
    if (s.length < 8 || frac(s, (x) => x.shape.flat > 0.5) < 0.6) return false;
    const m = moveToEnd(track(s, (x) => x.knuckle));
    const grew = s[s.length - 1].palm / s[m.from].palm; // > 1 when moving toward the camera
    const forwardAndDown = m.dy >= 0.25 && grew >= 1.2;
    const down = m.dy >= 0.5;
    return (down || forwardAndDown) && m.dy > Math.abs(m.dx);
  },

  please: (s) => {
    if (s.length < 12 || frac(s, (x) => x.shape.flat > 0.5) < 0.6) return false;
    return isCircle(track(s, (x) => x.knuckle));
  },

  sorry: (s) => {
    if (s.length < 12 || frac(s, (x) => x.shape.fist > 0.5) < 0.6) return false;
    return isCircle(track(s, (x) => x.knuckle));
  },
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

const WINDOW_MS = 2000;
/** If the hand disappears for this long, forget the motion so far. */
const LOST_HAND_MS = 400;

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
