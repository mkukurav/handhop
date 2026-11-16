/**
 * Decides when the learner has signed the current target correctly.
 *
 * Static signs must be held steadily for `holdMs` (so a hand passing through
 * a shape doesn't count). Motion signs count the moment their detector fires.
 */
import { MOTION_START_SHAPE, shapeMemberships } from './motion';
import type { RecognitionResult } from './recognizer';
import type { SignDef } from './signs';
import type { Prediction } from './types';

export type MatchStatus =
  | 'idle'
  | 'no-hand' // no hand in view
  | 'trying' // hand visible, not the target yet
  | 'ready' // motion sign: correct starting handshape, now move
  | 'holding' // static sign: correct, keep holding
  | 'wrong' // confidently showing a different sign
  | 'matched';

export interface MatchState {
  status: MatchStatus;
  /** 0..1 for the hold ring. */
  progress: number;
  /** What the recogniser thinks it sees (only if confident). */
  seeing: Prediction | null;
}

/** Brief tracking dropouts shorter than this don't reset the hold. */
const GRACE_MS = 150;
/** Holding a different sign this long counts as "that's not it". */
const WRONG_MS = 1200;

export class TargetMatcher {
  target: SignDef | null = null;
  private holdStart: number | null = null;
  private lastGood = 0;
  private wrongLabel: string | null = null;
  private wrongSince = 0;
  private done = false;

  constructor(
    public holdMs = 500,
    public threshold = 0.55,
  ) {}

  setTarget(sign: SignDef | null) {
    this.target = sign;
    this.holdStart = null;
    this.wrongLabel = null;
    this.done = false;
  }

  /** For keyboard mode / testing without a camera. */
  forceMatch() {
    if (this.target) this.done = true;
  }

  update(r: RecognitionResult, now: number): MatchState {
    const target = this.target;
    if (!target) return { status: 'idle', progress: 0, seeing: null };
    if (this.done) return { status: 'matched', progress: 1, seeing: null };

    const top = r.best[0];
    const seeing = top && top.score >= this.threshold ? top : null;

    if (!r.hand) {
      if (now - this.lastGood > GRACE_MS) this.holdStart = null;
      return { status: 'no-hand', progress: 0, seeing: null };
    }

    if (target.kind === 'motion') {
      if (r.motion.includes(target.id)) {
        this.done = true;
        return { status: 'matched', progress: 1, seeing };
      }
      const shape = MOTION_START_SHAPE[target.id];
      const ready = !!(shape && r.features && shapeMemberships(r.features)[shape] > 0.5);
      return { status: ready ? 'ready' : 'trying', progress: ready ? 0.25 : 0, seeing };
    }

    if (seeing?.label === target.id) {
      this.lastGood = now;
      this.holdStart ??= now;
      this.wrongLabel = null;
    } else if (now - this.lastGood > GRACE_MS) {
      this.holdStart = null;
    }

    if (this.holdStart !== null) {
      const progress = Math.min(1, (now - this.holdStart) / this.holdMs);
      if (progress >= 1) {
        this.done = true;
        return { status: 'matched', progress: 1, seeing };
      }
      return { status: 'holding', progress, seeing };
    }

    if (seeing && seeing.label !== target.id) {
      if (this.wrongLabel !== seeing.label) {
        this.wrongLabel = seeing.label;
        this.wrongSince = now;
      }
      if (now - this.wrongSince > WRONG_MS) return { status: 'wrong', progress: 0, seeing };
    } else {
      this.wrongLabel = null;
    }
    return { status: 'trying', progress: 0, seeing };
  }
}
