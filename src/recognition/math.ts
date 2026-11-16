import type { Vec3 } from './types';

export const v = (x: number, y: number, z = 0): Vec3 => ({ x, y, z });
export const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const scale = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
export const dist = (a: Vec3, b: Vec3) => len(sub(a, b));
export const norm = (a: Vec3): Vec3 => {
  const l = len(a) || 1;
  return scale(a, 1 / l);
};
export const mid = (a: Vec3, b: Vec3): Vec3 => scale(add(a, b), 0.5);

/** Angle in radians between two vectors (0 = same direction). */
export function angleBetween(a: Vec3, b: Vec3): number {
  const d = dot(norm(a), norm(b));
  return Math.acos(Math.max(-1, Math.min(1, d)));
}

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Fuzzy "x is high": 0 at or below lo, 1 at or above hi, linear between. */
export const high = (x: number, lo: number, hi: number) => clamp01((x - lo) / (hi - lo));
/** Fuzzy "x is low": 1 at or below lo, 0 at or above hi. */
export const low = (x: number, lo: number, hi: number) => 1 - high(x, lo, hi);
/** Fuzzy "x is near c": 1 at c, falling to 0 at c ± w. */
export const near = (x: number, c: number, w: number) => clamp01(1 - Math.abs(x - c) / w);

/** Wrap an angle to (-π, π]. */
export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a <= -Math.PI) a += 2 * Math.PI;
  return a;
}

export function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
