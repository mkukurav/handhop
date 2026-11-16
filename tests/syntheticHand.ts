/**
 * Turns the hand model's poses into fake camera frames for tests.
 *
 * MediaPipe coordinates: x right, y DOWN, z AWAY from the camera. We model a
 * right hand with its palm facing the camera, so the hand frame's thumb side
 * is image +x, "up" is image -y, and "out of the palm" is toward the camera.
 */
import { curled, type HandPose, LETTER_POSES, posedPoints, SHAPES, straight, THUMB } from '../src/hand/handModel';
import type { HandFrame, Vec3 } from '../src/recognition/types';

export { curled, straight, THUMB };
export type { HandPose };

const PALM = 0.09; // metres, wrist → middle knuckle

export function makeHand(pose: HandPose, opts: { t?: number; at?: { x: number; y: number }; scale?: number } = {}): HandFrame {
  const world: Vec3[] = posedPoints(pose).map((p) => ({ x: p.x * PALM, y: -p.y * PALM, z: -p.z * PALM }));
  const at = opts.at ?? { x: 0.5, y: 0.6 };
  const k = opts.scale ?? 2.2; // metres → image units
  const image = world.map((p) => ({ x: at.x + p.x * k, y: at.y + p.y * k, z: p.z * k }));
  return { t: opts.t ?? 0, image, world, handedness: 'Right', aspect: 1 };
}

export const POSES: Record<string, HandPose> = { ...LETTER_POSES, point: SHAPES.point };
