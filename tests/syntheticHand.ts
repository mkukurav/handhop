/**
 * A crude kinematic hand model for tests: give it finger bends and it returns
 * 21 MediaPipe-style landmarks. Not anatomically perfect, but good enough to
 * check that features and rules point the right way (no sign/axis mix-ups).
 *
 * Coordinates match MediaPipe: x right, y DOWN, z AWAY from the camera.
 * Default pose: right hand, palm facing the camera, fingers pointing up.
 */
import type { HandFrame, Vec3 } from '../src/recognition/types';

export interface FingerPose {
  /** Bend at the knuckle, PIP and DIP in radians (toward the palm). */
  bend: [number, number, number];
  /** Sideways spread in radians (+ toward the thumb side). */
  spread?: number;
}

export interface HandPose {
  index: FingerPose;
  middle: FingerPose;
  ring: FingerPose;
  pinky: FingerPose;
  /** Thumb joint positions in palm units in the hand frame (x toward thumb side, y up, z toward camera). */
  thumb: [Vec3, Vec3, Vec3, Vec3];
  /** Rotate the whole hand in the image plane (radians, + = counter-clockwise on screen). */
  roll?: number;
}

const PALM = 0.09; // metres, wrist → middle knuckle

// Knuckle positions (hand frame, palm units): x toward thumb, y up.
const MCP: Record<'index' | 'middle' | 'ring' | 'pinky', [number, number]> = {
  index: [0.3, 0.95],
  middle: [0, 1],
  ring: [-0.24, 0.95],
  pinky: [-0.45, 0.85],
};
const BONES: Record<'index' | 'middle' | 'ring' | 'pinky', [number, number, number]> = {
  index: [0.45, 0.28, 0.22],
  middle: [0.5, 0.31, 0.24],
  ring: [0.46, 0.29, 0.22],
  pinky: [0.36, 0.22, 0.2],
};

export const straight = (spread = 0): FingerPose => ({ bend: [0, 0.05, 0.05], spread });
export const curled = (): FingerPose => ({ bend: [1.5, 1.6, 0.9] });
export const bent = (): FingerPose => ({ bend: [0.6, 0.7, 0.4] });
export const hooked = (): FingerPose => ({ bend: [0.2, 1.3, 0.9] });

/** Thumb presets, as joint positions (CMC, MCP, IP, TIP). */
export const THUMB = {
  /** Folded across the palm (B, I, U, V...). */
  across: [v(0.25, 0.2, 0.05), v(0.35, 0.4, 0.15), v(0.2, 0.6, 0.25), v(0.0, 0.7, 0.3)] as [Vec3, Vec3, Vec3, Vec3],
  /** Sticking straight out to the side (L, Y). */
  out: [v(0.25, 0.2, 0.05), v(0.5, 0.35, 0.05), v(0.75, 0.45, 0.02), v(0.98, 0.52, 0)] as [Vec3, Vec3, Vec3, Vec3],
  /** Up along the side of the index finger (A). */
  side: [v(0.25, 0.2, 0.05), v(0.42, 0.45, 0.1), v(0.45, 0.7, 0.15), v(0.45, 0.92, 0.2)] as [Vec3, Vec3, Vec3, Vec3],
};

function v(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

/**
 * Build a frame. Hand frame → camera: for a right hand with the palm facing
 * the camera, the thumb side is on image +x, "up" is image -y, and "toward
 * the palm" is toward the camera (-z).
 */
export function makeHand(pose: HandPose, opts: { t?: number; at?: { x: number; y: number }; scale?: number } = {}): HandFrame {
  const local: Vec3[] = new Array(21);
  local[0] = v(0, 0, 0);
  pose.thumb.forEach((p, i) => (local[1 + i] = p));

  (['index', 'middle', 'ring', 'pinky'] as const).forEach((name, fi) => {
    const fp = pose[name];
    const [mx, my] = MCP[name];
    const base = 5 + fi * 4;
    local[base] = v(mx, my, 0);
    const spread = fp.spread ?? 0;
    let angle = 0;
    let p = local[base];
    for (let j = 0; j < 3; j++) {
      angle += fp.bend[j];
      // Finger direction: up (+y) rotated toward the palm (+z = toward camera in the hand frame) by `angle`.
      const dir = v(Math.sin(spread) * Math.cos(angle), Math.cos(spread) * Math.cos(angle), Math.sin(angle));
      p = v(p.x + dir.x * BONES[name][j], p.y + dir.y * BONES[name][j], p.z + dir.z * BONES[name][j]);
      local[base + 1 + j] = p;
    }
  });

  // Hand frame → camera frame (metres), then optional roll in the image plane.
  const roll = pose.roll ?? 0;
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  const world = local.map((p) => {
    const x = p.x * PALM;
    const y = -p.y * PALM;
    const z = -p.z * PALM;
    return v(x * c + y * s, -x * s + y * c, z);
  });

  const at = opts.at ?? { x: 0.5, y: 0.6 };
  const k = opts.scale ?? 2.2; // metres → image units
  const image = world.map((p) => v(at.x + p.x * k, at.y + p.y * k, p.z * k));
  return { t: opts.t ?? 0, image, world, handedness: 'Right', aspect: 1 };
}

const fist = () => ({ index: curled(), middle: curled(), ring: curled(), pinky: curled() });

export const POSES: Record<string, HandPose> = {
  A: { ...fist(), thumb: THUMB.side },
  B: { index: straight(), middle: straight(), ring: straight(), pinky: straight(), thumb: THUMB.across },
  I: { ...fist(), pinky: straight(), thumb: THUMB.across },
  L: { ...fist(), index: straight(), thumb: THUMB.out },
  Y: { ...fist(), pinky: straight(-0.3), thumb: THUMB.out },
  U: { ...fist(), index: straight(), middle: straight(), thumb: THUMB.across },
  V: { ...fist(), index: straight(0.25), middle: straight(-0.2), thumb: THUMB.across },
  W: { index: straight(0.25), middle: straight(), ring: straight(-0.25), pinky: curled(), thumb: THUMB.across },
  X: { ...fist(), index: hooked(), thumb: THUMB.across },
  H: { ...fist(), index: straight(), middle: straight(), thumb: THUMB.across, roll: Math.PI / 2 },
  G: { ...fist(), index: straight(), thumb: THUMB.out, roll: Math.PI / 2 },
  /** The Z / "1" handshape. */
  point: { ...fist(), index: straight(), thumb: THUMB.across },
};
