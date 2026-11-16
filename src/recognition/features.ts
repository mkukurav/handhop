/**
 * Turns raw MediaPipe landmarks into a handful of human-readable measurements
 * ("is the index finger straight?", "where is the thumb tip?") that the
 * rule-based classifier and the motion detectors use.
 *
 * Conventions
 * - "palm units": distances divided by the wrist → middle-knuckle length, so
 *   the numbers are the same for big and small hands and near/far cameras.
 * - The hand's local frame (`local`): origin at the wrist, +y toward the
 *   middle knuckle, +x across the knuckles toward the THUMB side. This frame
 *   is the same for left and right hands, so rules don't care which hand signs.
 * - Screen directions (`dir`, `handDir`) use y pointing UP.
 */
import { angleBetween, cross, dist, dot, high, low, norm, scale, sub } from './math';
import { FINGERS, FINGER_NAMES, type FingerName, type HandFrame, LM, type Vec3 } from './types';

export interface Dir2 {
  x: number;
  y: number;
}

export interface HandFeatures {
  /** Total bend of each finger in radians (≈0 straight, ≈3+ fully curled). */
  flex: Record<FingerName, number>;
  /** Bend at the base knuckle (MCP). */
  baseFlex: Record<FingerName, number>;
  /** Bend at the middle + end joints (PIP + DIP; thumb: IP). */
  tipFlex: Record<FingerName, number>;
  /** 0..1 fuzzy membership: is the finger straight? */
  straight: Record<FingerName, number>;
  /** 0..1 fuzzy membership: is the finger curled into the palm? */
  curled: Record<FingerName, number>;
  /** On-screen direction from finger base to tip (unit, y up). */
  dir: Record<FingerName, Dir2>;
  /** On-screen direction of the index finger's first bone (MCP → PIP). */
  indexProxDir: Dir2;
  /** On-screen direction wrist → middle knuckle. */
  handDir: Dir2;
  /** All 21 landmarks in the hand's local frame, palm units. */
  local: Vec3[];
  /** Thumb tip position across the knuckles: 0 = index knuckle, 1 = pinky knuckle, < 0 = beyond the index. */
  thumbAcross: number;
  /** How far the thumb tip sticks out past the index knuckle, sideways (palm units). */
  thumbOut: number;
  /** Thumb tip height along the hand (0 = wrist, 1 = middle knuckle). */
  thumbHeight: number;
  /** Mean height of the four fingertips. */
  tipsHeight: number;
  /** Camera depth of thumb tip minus the index/middle middle-joints. + means thumb is behind the fingers. */
  thumbDepth: number;
  /** Fingertip gap divided by knuckle gap (≈1 together, 2+ spread). */
  spreadIM: number;
  spreadMR: number;
  spreadRP: number;
  /** > 0 when the index and middle fingers are crossed (R). */
  crossIM: number;
  /** Distances from the thumb tip (palm units). */
  thumbTo: {
    indexTip: number;
    middleTip: number;
    ringTip: number;
    pinkyTip: number;
    indexPip: number;
    middlePip: number;
  };
  /** Wrist → middle knuckle length on screen (aspect-corrected image units). */
  palmSizeImage: number;
}

/** Image landmarks with x (and z, which shares x's scale) stretched so x and y use the same units. */
export function imagePoints(frame: HandFrame): Vec3[] {
  const a = frame.aspect;
  return frame.image.map((p) => ({ x: p.x * a, y: p.y, z: p.z * a }));
}

function screenDir(from: Vec3, to: Vec3): Dir2 {
  const dx = to.x - from.x;
  const dy = -(to.y - from.y); // flip so +y is up
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
}

export function computeFeatures(frame: HandFrame): HandFeatures {
  const w = frame.world;
  const img = imagePoints(frame);

  // --- Finger bends (world coordinates, so they don't depend on camera angle) ---
  const flex = {} as Record<FingerName, number>;
  const baseFlex = {} as Record<FingerName, number>;
  const tipFlex = {} as Record<FingerName, number>;
  const straight = {} as Record<FingerName, number>;
  const curled = {} as Record<FingerName, number>;
  const dir = {} as Record<FingerName, Dir2>;

  for (const name of FINGER_NAMES) {
    const [a, b, c, d] = FINGERS[name];
    // Thumb: bones CMC→MCP→IP→TIP. Other fingers: (wrist→)MCP→PIP→DIP→TIP.
    const root = name === 'thumb' ? w[a] : w[LM.WRIST];
    const j0 = name === 'thumb' ? w[b] : w[a];
    const j1 = name === 'thumb' ? w[c] : w[b];
    const j2 = name === 'thumb' ? w[d] : w[c];
    const j3 = name === 'thumb' ? null : w[d];

    const b0 = sub(j0, root);
    const b1 = sub(j1, j0);
    const b2 = sub(j2, j1);
    const base = angleBetween(b0, b1);
    let tip = angleBetween(b1, b2);
    if (j3) tip += angleBetween(b2, sub(j3, j2));

    baseFlex[name] = base;
    tipFlex[name] = tip;
    flex[name] = base + tip;

    if (name === 'thumb') {
      straight[name] = low(flex[name], 0.5, 1.0);
      curled[name] = high(flex[name], 1.0, 1.6);
    } else {
      straight[name] = low(flex[name], 0.6, 1.2);
      curled[name] = high(flex[name], 2.0, 2.7);
    }
    dir[name] = screenDir(img[a === 1 ? b : a], img[d]);
  }

  // --- Hand-local frame ---
  const palm = dist(w[LM.WRIST], w[LM.MIDDLE_MCP]) || 1e-6;
  const origin = w[LM.WRIST];
  const up = norm(sub(w[LM.MIDDLE_MCP], origin));
  const acrossRaw = sub(w[LM.INDEX_MCP], w[LM.PINKY_MCP]);
  const across = norm(sub(acrossRaw, scale(up, dot(acrossRaw, up))));
  const normal = cross(up, across);
  const local = w.map((p) => {
    const r = sub(p, origin);
    return { x: dot(r, across) / palm, y: dot(r, up) / palm, z: dot(r, normal) / palm };
  });

  const L = local;
  const knuckleSpan = L[LM.INDEX_MCP].x - L[LM.PINKY_MCP].x || 1e-6;
  const thumbAcross = (L[LM.INDEX_MCP].x - L[LM.THUMB_TIP].x) / knuckleSpan;
  const thumbOut = L[LM.THUMB_TIP].x - L[LM.INDEX_MCP].x;
  const thumbHeight = L[LM.THUMB_TIP].y;
  const tipsHeight =
    (L[LM.INDEX_TIP].y + L[LM.MIDDLE_TIP].y + L[LM.RING_TIP].y + L[LM.PINKY_TIP].y) / 4;

  // --- Depth: MediaPipe image z is smaller when closer to the camera ---
  const palmSizeImage = dist(img[LM.WRIST], img[LM.MIDDLE_MCP]) || 1e-6;
  const pipDepth = (img[LM.INDEX_PIP].z + img[LM.MIDDLE_PIP].z) / 2;
  const thumbDepth = (img[LM.THUMB_TIP].z - pipDepth) / palmSizeImage;

  const gap = (tipA: number, tipB: number, mcpA: number, mcpB: number) =>
    dist(w[tipA], w[tipB]) / (dist(w[mcpA], w[mcpB]) || 1e-6);

  const td = (i: number) => dist(w[LM.THUMB_TIP], w[i]) / palm;

  return {
    flex,
    baseFlex,
    tipFlex,
    straight,
    curled,
    dir,
    indexProxDir: screenDir(img[LM.INDEX_MCP], img[LM.INDEX_PIP]),
    handDir: screenDir(img[LM.WRIST], img[LM.MIDDLE_MCP]),
    local,
    thumbAcross,
    thumbOut,
    thumbHeight,
    tipsHeight,
    thumbDepth,
    spreadIM: gap(LM.INDEX_TIP, LM.MIDDLE_TIP, LM.INDEX_MCP, LM.MIDDLE_MCP),
    spreadMR: gap(LM.MIDDLE_TIP, LM.RING_TIP, LM.MIDDLE_MCP, LM.RING_MCP),
    spreadRP: gap(LM.RING_TIP, LM.PINKY_TIP, LM.RING_MCP, LM.PINKY_MCP),
    crossIM: L[LM.MIDDLE_TIP].x - L[LM.INDEX_TIP].x,
    thumbTo: {
      indexTip: td(LM.INDEX_TIP),
      middleTip: td(LM.MIDDLE_TIP),
      ringTip: td(LM.RING_TIP),
      pinkyTip: td(LM.PINKY_TIP),
      indexPip: td(LM.INDEX_PIP),
      middlePip: td(LM.MIDDLE_PIP),
    },
    palmSizeImage,
  };
}
