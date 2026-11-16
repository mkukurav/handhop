/**
 * Secret: hold up your middle finger and Hop does a backflip.
 *
 * Runs on every camera frame app-wide (see main.ts) and fires a
 * `handhop:flip` window event. Screens with Hop on them listen for it.
 */
import type { HandFeatures } from './features';
import { high, low } from './math';

/** 0..1: middle finger up, index/ring/pinky folded (thumb can be anywhere). */
export function middleFingerScore(f: HandFeatures): number {
  const up = (n: keyof HandFeatures['flex']) => low(f.flex[n], 0.9, 1.6);
  const down = (n: keyof HandFeatures['flex']) => high(f.flex[n], 1.5, 2.2);
  return Math.min(up('middle'), down('index'), down('ring'), down('pinky'));
}

/** Fires once the gesture has been held for `holdMs`, then waits `cooldownMs`. */
export class FlipTrigger {
  private since: number | null = null;
  private lastFired = -Infinity;

  constructor(
    private holdMs = 350,
    private cooldownMs = 2000,
  ) {}

  update(showing: boolean, now: number): boolean {
    if (!showing) {
      this.since = null;
      return false;
    }
    this.since ??= now;
    if (now - this.since < this.holdMs || now - this.lastFired < this.cooldownMs) return false;
    this.lastFired = now;
    this.since = null;
    return true;
  }
}

export const FLIP_EVENT = 'handhop:flip';
/** How long a flip takes, in seconds. */
export const FLIP_S = 0.7;

/** Rotation for a backflip at progress u (0..1). Hop faces right, so a backflip turns counter-clockwise. */
export function flipAngle(u: number): number {
  const k = Math.max(0, Math.min(1, u));
  const ease = k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k);
  return -2 * Math.PI * ease;
}
