/**
 * Draws a cartoon hand on a canvas from a HandPose (see hand/handModel.ts).
 *
 * Each finger bone is a fat rounded line. Bones are painted back-to-front with
 * a dark outline, so a finger in front of the palm (or a thumb across a fist)
 * visibly overlaps what's behind it.
 */
import { type HandPose, type HandView, handPoints, rotate } from '../hand/handModel';
import type { Vec3 } from '../recognition/types';

export interface HandDrawOptions {
  /** Where the wrist goes, in canvas units. */
  x: number;
  y: number;
  /** Canvas units per palm length. */
  scale: number;
  /** Overrides the pose's own view. */
  view?: HandView;
  /** Flip left/right so it matches what you see in a mirrored camera (default true). */
  mirror?: boolean;
}

export interface P2 {
  x: number;
  y: number;
}

const FILL = '#c9ece7';
const OUTLINE = '#0f6f68';
const OUTLINE_W = 2;

/** Bone list: [from landmark, to landmark, width in palm units, parent bone index or -1]. */
const BONES: [number, number, number, number][] = [
  [1, 2, 0.27, -1], [2, 3, 0.23, 0], [3, 4, 0.21, 1], // thumb
  [5, 6, 0.2, -1], [6, 7, 0.19, 3], [7, 8, 0.18, 4], // index
  [9, 10, 0.21, -1], [10, 11, 0.2, 6], [11, 12, 0.19, 7], // middle
  [13, 14, 0.2, -1], [14, 15, 0.19, 9], [15, 16, 0.18, 10], // ring
  [17, 18, 0.17, -1], [18, 19, 0.16, 12], [19, 20, 0.155, 13], // pinky
];

/** Outline of the palm in the hand frame (z = 0). */
const PALM: [number, number][] = [
  [-0.36, 0.02], [-0.5, 0.45], [-0.5, 0.82], [-0.24, 0.97], [0, 1.02], [0.3, 0.97], [0.42, 0.78], [0.42, 0.42], [0.28, 0.02],
];
const PALM_CENTER: Vec3 = { x: 0, y: 0.55, z: 0 };

/** Screen positions of the 21 landmarks (handy for drawing fingertip trails). */
export function projectHand(pose: HandPose, o: HandDrawOptions): P2[] {
  const view = o.view ?? pose.view;
  return handPoints(pose).map((p) => toScreen(rotate(p, view), o));
}

function toScreen(p: Vec3, o: HandDrawOptions): P2 {
  const flip = o.mirror === false ? 1 : -1;
  return { x: o.x + flip * p.x * o.scale, y: o.y - p.y * o.scale };
}

export function drawHand(ctx: CanvasRenderingContext2D, pose: HandPose, o: HandDrawOptions): P2[] {
  const view = o.view ?? pose.view;
  const world = handPoints(pose).map((p) => rotate(p, view));
  const pts = world.map((p) => toScreen(p, o));
  const s = o.scale;
  const rot = (x: number, y: number, z = 0) => rotate({ x, y, z }, view);

  type Item = { depth: number; draw: () => void };
  const items: Item[] = [];
  const drawn = new Set<number>();

  const line = (a: P2, b: P2, width: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };
  /** Paint over the outline where two connected bones meet, so a finger reads as one piece. */
  const blend = (from: P2, toward: P2, width: number, maxLen: number) => {
    const dx = toward.x - from.x;
    const dy = toward.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return;
    const k = Math.min(1, maxLen / len);
    line(from, { x: from.x + dx * k, y: from.y + dy * k }, width, FILL);
  };

  // Forearm
  const armEnd = toScreen(rot(-0.02, -0.9), o);
  const wrist = pts[0];
  items.push({
    depth: (rot(0, -0.45).z ?? 0) - 0.08,
    draw: () => {
      line(wrist, armEnd, 0.58 * s + OUTLINE_W * 2, OUTLINE);
      line(wrist, armEnd, 0.58 * s, FILL);
    },
  });

  // Palm
  const palmWorld = PALM.map(([x, y]) => rot(x, y));
  const palmPts = palmWorld.map((p) => toScreen(p, o));
  const palmCenter = toScreen(rotate(PALM_CENTER, view), o);
  items.push({
    depth: palmWorld.reduce((sum, p) => sum + p.z, 0) / palmWorld.length - 0.04,
    draw: () => {
      const pad = 0.16 * s;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      palmPts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = pad + OUTLINE_W * 2;
      ctx.stroke();
      ctx.strokeStyle = FILL;
      ctx.lineWidth = pad;
      ctx.stroke();
      ctx.fillStyle = FILL;
      ctx.fill();
      // Merge into the forearm.
      blend(wrist, armEnd, 0.58 * s, 0.3 * s);
    },
  });

  BONES.forEach(([a, b, w, parent], i) => {
    const width = w * s;
    items.push({
      depth: (world[a].z + world[b].z) / 2 + i * 1e-4,
      draw: () => {
        line(pts[a], pts[b], width + OUTLINE_W * 2, OUTLINE);
        line(pts[a], pts[b], width, FILL);
        // Blend into neighbours that are already painted (they're behind us).
        if (parent === -1) {
          blend(pts[a], palmCenter, width, 0.22 * s);
        } else if (drawn.has(parent)) {
          const [pa, , pw] = BONES[parent];
          blend(pts[a], pts[pa], Math.min(width, pw * s), width * 0.9);
        }
        const child = BONES.findIndex((bone) => bone[3] === i);
        if (child !== -1 && drawn.has(child)) {
          const [, cb, cw] = BONES[child];
          blend(pts[b], pts[cb], Math.min(width, cw * s), width * 0.9);
        }
        drawn.add(i);
      },
    });
  });

  ctx.save();
  ctx.lineCap = 'round';
  items.sort((p, q) => p.depth - q.depth).forEach((it) => it.draw());
  ctx.restore();
  return pts;
}

/** Bounding box of a posed hand at scale 1 with the wrist at (0, 0). */
export function handBounds(pose: HandPose, view?: HandView, mirror = true) {
  const pts = projectHand(pose, { x: 0, y: 0, scale: 1, view, mirror });
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}
