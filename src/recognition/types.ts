/** A 3D point. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * One frame of hand-tracking output for a single hand.
 *
 * MediaPipe gives 21 landmarks per hand:
 *   0 wrist
 *   1-4   thumb  (CMC, MCP, IP, TIP)
 *   5-8   index  (MCP, PIP, DIP, TIP)
 *   9-12  middle (MCP, PIP, DIP, TIP)
 *   13-16 ring   (MCP, PIP, DIP, TIP)
 *   17-20 pinky  (MCP, PIP, DIP, TIP)
 */
export interface HandFrame {
  /** performance.now() timestamp in ms. */
  t: number;
  /** Image landmarks: x, y in [0, 1] of the (un-mirrored) video frame, z is relative depth. */
  image: Vec3[];
  /** World landmarks in meters, centered on the hand. Better for angles. */
  world: Vec3[];
  /** MediaPipe's handedness label. Only used to mirror left hands for the trained model. */
  handedness: 'Left' | 'Right';
  /** Video width / height, so image x and y can be put on the same scale. */
  aspect: number;
}

export interface Prediction {
  label: string;
  /** 0..1 */
  score: number;
}

export const LM = {
  WRIST: 0,
  THUMB_CMC: 1,
  THUMB_MCP: 2,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_DIP: 7,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_DIP: 11,
  MIDDLE_TIP: 12,
  RING_MCP: 13,
  RING_PIP: 14,
  RING_DIP: 15,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_PIP: 18,
  PINKY_DIP: 19,
  PINKY_TIP: 20,
} as const;

/** Landmark indices for each finger, base to tip. */
export const FINGERS = {
  thumb: [1, 2, 3, 4],
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
} as const;

export type FingerName = keyof typeof FINGERS;
export const FINGER_NAMES: FingerName[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];
