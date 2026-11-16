/**
 * A simple kinematic hand: give it finger bends and it returns 21 points laid
 * out like MediaPipe's landmarks. Used for
 *   - the "what does this sign look like" pictures (ui/handDrawing.ts), and
 *   - tests (tests/syntheticHand.ts turns these into fake camera frames).
 *
 * Hand frame, in palm units (wrist → middle knuckle = 1):
 *   x → toward the thumb side,  y → toward the fingertips,
 *   z → out of the palm (toward whoever the palm is facing).
 *
 * It's a sketch of a hand, not anatomy. Poses were tuned by eye.
 */
import type { Vec3 } from '../recognition/types';

export interface FingerPose {
  /** Bend at the knuckle, middle joint and end joint, in radians toward the palm. */
  bend: [number, number, number];
  /** Sideways lean in radians (+ toward the thumb side). */
  spread?: number;
}

/** Thumb joints given directly: base, knuckle, middle joint, tip. */
export type ThumbPose = [Vec3, Vec3, Vec3, Vec3];

export interface HandPose {
  index: FingerPose;
  middle: FingerPose;
  ring: FingerPose;
  pinky: FingerPose;
  thumb: ThumbPose;
  /** How the whole hand is turned (see HandView). */
  view?: HandView;
}

/** Rotations of the whole hand, applied in this order: pitch, yaw, roll. */
export interface HandView {
  /** Tip the fingertips toward the viewer (radians). */
  pitch?: number;
  /** Turn about the vertical axis. π shows the back of the hand. */
  yaw?: number;
  /** Rotate in the picture plane. π/2 lays the hand sideways. */
  roll?: number;
}

export type FingerName = 'index' | 'middle' | 'ring' | 'pinky';
export const FINGER_ORDER: FingerName[] = ['index', 'middle', 'ring', 'pinky'];

/** Knuckle positions (x, y). */
export const KNUCKLES: Record<FingerName, [number, number]> = {
  index: [0.3, 0.95],
  middle: [0, 1],
  ring: [-0.24, 0.95],
  pinky: [-0.45, 0.85],
};
const BONES: Record<FingerName, [number, number, number]> = {
  index: [0.45, 0.28, 0.22],
  middle: [0.5, 0.31, 0.24],
  ring: [0.46, 0.29, 0.22],
  pinky: [0.36, 0.22, 0.2],
};

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** The 21 landmarks in the hand frame, before the view rotation. */
export function handPoints(pose: HandPose): Vec3[] {
  const pts: Vec3[] = new Array(21);
  pts[0] = v(0, 0, 0);
  pose.thumb.forEach((p, i) => (pts[1 + i] = p));
  FINGER_ORDER.forEach((name, fi) => {
    const fp = pose[name];
    const [mx, my] = KNUCKLES[name];
    const base = 5 + fi * 4;
    const spread = fp.spread ?? 0;
    let angle = 0;
    let p = v(mx, my, 0);
    pts[base] = p;
    for (let j = 0; j < 3; j++) {
      angle += fp.bend[j];
      const len = BONES[name][j];
      p = v(
        p.x + Math.sin(spread) * Math.cos(angle) * len,
        p.y + Math.cos(spread) * Math.cos(angle) * len,
        p.z + Math.sin(angle) * len,
      );
      pts[base + 1 + j] = p;
    }
  });
  return pts;
}

export function rotate(p: Vec3, view: HandView = {}): Vec3 {
  let { x, y, z } = p;
  const pitch = view.pitch ?? 0;
  const yaw = view.yaw ?? 0;
  const roll = view.roll ?? 0;
  if (pitch) {
    const c = Math.cos(pitch);
    const s = Math.sin(pitch);
    [y, z] = [y * c - z * s, y * s + z * c];
  }
  if (yaw) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    [x, z] = [x * c + z * s, -x * s + z * c];
  }
  if (roll) {
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  return { x, y, z };
}

/** Landmarks with the pose's view rotation applied. */
export function posedPoints(pose: HandPose, view: HandView | undefined = pose.view): Vec3[] {
  return handPoints(pose).map((p) => rotate(p, view));
}

/** Blend two poses (u = 0 → a, u = 1 → b). */
export function lerpPose(a: HandPose, b: HandPose, u: number): HandPose {
  const mix = (x: number, y: number) => x + (y - x) * u;
  const finger = (fa: FingerPose, fb: FingerPose): FingerPose => ({
    bend: [mix(fa.bend[0], fb.bend[0]), mix(fa.bend[1], fb.bend[1]), mix(fa.bend[2], fb.bend[2])],
    spread: mix(fa.spread ?? 0, fb.spread ?? 0),
  });
  return {
    index: finger(a.index, b.index),
    middle: finger(a.middle, b.middle),
    ring: finger(a.ring, b.ring),
    pinky: finger(a.pinky, b.pinky),
    thumb: a.thumb.map((p, i) => v(mix(p.x, b.thumb[i].x), mix(p.y, b.thumb[i].y), mix(p.z, b.thumb[i].z))) as ThumbPose,
    view: a.view,
  };
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

export const straight = (spread = 0): FingerPose => ({ bend: [0, 0.05, 0.05], spread });
export const curled = (): FingerPose => ({ bend: [1.5, 1.6, 0.9] });
/** Curled, but draped over a thumb tucked underneath (M, N, T). */
const draped = (): FingerPose => ({ bend: [1.25, 1.45, 0.7] });
const hooked = (): FingerPose => ({ bend: [0.2, 1.3, 0.9] });
const fistFingers = () => ({ index: curled(), middle: curled(), ring: curled(), pinky: curled() });

const thumb = (...p: [number, number, number][]): ThumbPose => p.map(([x, y, z]) => v(x, y, z)) as ThumbPose;

export const THUMB = {
  /** Folded across the palm (B, U, V…). */
  across: thumb([0.25, 0.2, 0.05], [0.35, 0.4, 0.15], [0.2, 0.6, 0.25], [0.0, 0.7, 0.3]),
  /** Sticking straight out to the side (L, Y). */
  out: thumb([0.25, 0.2, 0.05], [0.5, 0.35, 0.05], [0.75, 0.45, 0.02], [0.98, 0.52, 0]),
  /** Up along the side of the index finger (A, G). */
  side: thumb([0.25, 0.2, 0.05], [0.42, 0.45, 0.1], [0.45, 0.7, 0.15], [0.45, 0.92, 0.2]),
  /** Wrapped across the front of a fist (S, I). */
  front: thumb([0.28, 0.15, 0.1], [0.42, 0.4, 0.35], [0.25, 0.62, 0.6], [0.0, 0.72, 0.66]),
};

// ---------------------------------------------------------------------------
// One pose per static letter
// ---------------------------------------------------------------------------

const SIDEWAYS: HandView = { yaw: Math.PI, roll: -Math.PI / 2 };

export const LETTER_POSES: Record<string, HandPose> = {
  A: { ...fistFingers(), thumb: THUMB.side },
  B: { index: straight(), middle: straight(), ring: straight(), pinky: straight(), thumb: THUMB.across },
  C: {
    index: { bend: [0.5, 0.6, 0.4] },
    middle: { bend: [0.5, 0.6, 0.4] },
    ring: { bend: [0.5, 0.6, 0.4] },
    pinky: { bend: [0.5, 0.6, 0.4] },
    thumb: thumb([0.25, 0.2, 0.1], [0.4, 0.3, 0.35], [0.42, 0.45, 0.6], [0.38, 0.65, 0.78]),
    view: { yaw: 1.1 },
  },
  D: {
    index: straight(),
    middle: { bend: [0.9, 1.0, 0.5] },
    ring: curled(),
    pinky: curled(),
    thumb: thumb([0.25, 0.2, 0.1], [0.4, 0.5, 0.35], [0.3, 0.8, 0.62], [0.05, 1.0, 0.8]),
  },
  E: {
    index: { bend: [0.5, 1.7, 1.2] },
    middle: { bend: [0.5, 1.7, 1.2] },
    ring: { bend: [0.5, 1.7, 1.2] },
    pinky: { bend: [0.5, 1.7, 1.2] },
    thumb: thumb([0.25, 0.2, 0.08], [0.38, 0.45, 0.22], [0.15, 0.7, 0.38], [-0.1, 0.78, 0.42]),
  },
  F: {
    index: { bend: [0.7, 0.9, 0.5] },
    middle: straight(0.12),
    ring: straight(-0.08),
    pinky: straight(-0.28),
    thumb: thumb([0.25, 0.2, 0.1], [0.42, 0.5, 0.35], [0.45, 0.85, 0.6], [0.32, 1.1, 0.74]),
  },
  // G and H: palm toward the signer, pointing across the body, thumb on top.
  G: { ...fistFingers(), index: straight(), thumb: THUMB.side, view: SIDEWAYS },
  H: { ...fistFingers(), index: straight(), middle: straight(), thumb: THUMB.across, view: SIDEWAYS },
  I: { ...fistFingers(), pinky: straight(), thumb: THUMB.front },
  K: {
    index: straight(0.1),
    middle: { bend: [0.5, 0.05, 0.05], spread: -0.1 },
    ring: curled(),
    pinky: curled(),
    thumb: thumb([0.25, 0.2, 0.05], [0.42, 0.6, 0.12], [0.3, 0.95, 0.2], [0.12, 1.2, 0.25]),
  },
  L: { ...fistFingers(), index: straight(), thumb: THUMB.out },
  M: {
    index: draped(),
    middle: draped(),
    ring: draped(),
    pinky: curled(),
    thumb: thumb([0.25, 0.2, 0.08], [0.3, 0.42, 0.25], [-0.08, 0.66, 0.38], [-0.34, 0.82, 0.4]),
  },
  N: {
    index: draped(),
    middle: draped(),
    ring: curled(),
    pinky: curled(),
    thumb: thumb([0.25, 0.2, 0.08], [0.36, 0.42, 0.25], [0.1, 0.66, 0.38], [-0.12, 0.85, 0.4]),
  },
  O: {
    index: { bend: [0.7, 0.9, 0.5] },
    middle: { bend: [0.7, 0.9, 0.5] },
    ring: { bend: [0.7, 0.9, 0.5] },
    pinky: { bend: [0.7, 0.9, 0.5] },
    thumb: thumb([0.25, 0.2, 0.1], [0.42, 0.5, 0.35], [0.42, 0.85, 0.62], [0.28, 1.1, 0.78]),
    view: { yaw: 1.0 },
  },
  P: {
    index: straight(0.1),
    middle: { bend: [0.5, 0.05, 0.05], spread: -0.1 },
    ring: curled(),
    pinky: curled(),
    thumb: thumb([0.25, 0.2, 0.05], [0.42, 0.6, 0.12], [0.3, 0.95, 0.2], [0.12, 1.2, 0.25]),
    view: { roll: -2.3 },
  },
  Q: { ...fistFingers(), index: straight(), thumb: THUMB.side, view: { roll: -2.8 } },
  R: {
    ...fistFingers(),
    index: straight(-0.25),
    middle: { bend: [0.12, 0.05, 0.05], spread: 0.25 },
    thumb: THUMB.across,
  },
  S: { ...fistFingers(), thumb: THUMB.front },
  T: {
    index: draped(),
    middle: curled(),
    ring: curled(),
    pinky: curled(),
    thumb: thumb([0.25, 0.2, 0.08], [0.4, 0.42, 0.25], [0.25, 0.68, 0.38], [0.16, 0.95, 0.42]),
  },
  U: { ...fistFingers(), index: straight(), middle: straight(), thumb: THUMB.across },
  V: { ...fistFingers(), index: straight(0.25), middle: straight(-0.2), thumb: THUMB.across },
  W: {
    index: straight(0.25),
    middle: straight(),
    ring: straight(-0.25),
    pinky: curled(),
    thumb: thumb([0.25, 0.2, 0.05], [0.3, 0.4, 0.2], [0.0, 0.52, 0.34], [-0.3, 0.6, 0.38]),
  },
  X: { ...fistFingers(), index: hooked(), thumb: THUMB.across },
  Y: { ...fistFingers(), pinky: straight(-0.3), thumb: THUMB.out },
};

/** Handshapes used by the motion signs. */
export const SHAPES = {
  /** Index finger pointing (Z). */
  point: { ...fistFingers(), index: straight(), thumb: THUMB.across } as HandPose,
  flat: LETTER_POSES.B,
  fist: LETTER_POSES.S,
  fistThumbUp: LETTER_POSES.A,
  pinky: LETTER_POSES.I,
  /** "no", open: index + middle + thumb held apart like a beak. */
  beakOpen: {
    ...fistFingers(),
    index: { bend: [0.3, 0.05, 0.05] },
    middle: { bend: [0.3, 0.05, 0.05] },
    thumb: thumb([0.25, 0.2, 0.1], [0.42, 0.4, 0.3], [0.36, 0.5, 0.52], [0.2, 0.6, 0.7]),
  } as HandPose,
  /** "no", closed: fingers snapped down onto the thumb. */
  beakClosed: {
    ...fistFingers(),
    index: { bend: [1.15, 0.1, 0.1] },
    middle: { bend: [1.15, 0.1, 0.1] },
    thumb: thumb([0.25, 0.2, 0.1], [0.42, 0.6, 0.35], [0.35, 0.95, 0.65], [0.2, 1.2, 0.85]),
  } as HandPose,
};
