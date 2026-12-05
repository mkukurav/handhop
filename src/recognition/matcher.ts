/**
 * Decides when the learner has signed the current target correctly.
 *
 * Static signs must be held steadily for `holdMs` (so a hand passing through
 * a shape doesn't count). Motion signs count the moment their detector fires.
 *
 * "Wrong" is judged from what the learner does, not from the recogniser naming
 * some other sign (its best guess flickers and often isn't confident):
 * - static target: the hand settles and stays still for WRONG_MS without the target showing;
 * - motion target: the hand makes a real movement and comes to rest without the
 *   detector firing, or sits still in the wrong starting handshape.
 */
import { MOTION_LANDMARK, MOTION_START_SHAPE, shapeMemberships } from './motion';
import type { RecognitionResult } from './recognizer';
import type { SignDef } from './signs';
import { type HandFrame, LM, type Prediction } from './types';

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
/** Holding still in a non-target sign this long counts as "that's not it". */
const WRONG_MS = 1000;
/** Smoothed hand speed (palm lengths per second) below which the hand counts as still. */
const STILL_SPEED = 1.2;
/** Smoothing time constant for the speed estimate. */
const SPEED_TAU_MS = 120;
/** Motion signs: a movement this long (palm lengths) is an attempt, not a fidget. */
const ATTEMPT_PATH = 1.5;
/** Motion signs: once an attempt comes to rest this long without matching, it's wrong. */
const SETTLE_MS = 450;
/** Ignore movement right after the hand appears (it's being raised into view). */
const ENTER_MS = 500;

export class TargetMatcher {
  target: SignDef | null = null;
  private holdStart: number | null = null;
  private lastGood = 0;
  private done = false;
  // Movement tracking (for judging "wrong").
  private prev: { x: number; y: number }[] | null = null;
  private prevT = 0;
  private speed = 0;
  private handSince: number | null = null;
  private stillSince: number | null = null;
  /** Static: already reported wrong for this still spell. */
  private flagged = false;
  /** Motion: how far the sign's landmark has travelled in the current attempt (palm lengths). */
  private attemptPath = 0;

  constructor(
    public holdMs = 500,
    public threshold = 0.55,
  ) {}

  setTarget(sign: SignDef | null) {
    this.target = sign;
    this.holdStart = null;
    this.done = false;
    this.stillSince = null;
    this.flagged = false;
    this.attemptPath = 0;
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
      this.prev = null;
      this.handSince = null;
      this.stillSince = null;
      this.flagged = false;
      this.attemptPath = 0;
      return { status: 'no-hand', progress: 0, seeing: null };
    }

    const moved = this.track(r.frame ?? null, now, target);
    const settled = this.stillSince !== null ? now - this.stillSince : 0;

    if (target.kind === 'motion') {
      if (r.motion.includes(target.id)) {
        this.done = true;
        return { status: 'matched', progress: 1, seeing };
      }
      const shape = MOTION_START_SHAPE[target.id];
      const ready = !!(shape && r.features && shapeMemberships(r.features)[shape] > 0.5);
      if (this.stillSince === null) {
        // Moving: grow the attempt (unless the hand is still being raised into view).
        if (now - (this.handSince ?? now) > ENTER_MS) this.attemptPath += moved;
        this.flagged = false;
      } else if (this.attemptPath >= ATTEMPT_PATH && settled > SETTLE_MS) {
        // Made a movement and stopped, but the detector never fired.
        this.attemptPath = 0;
        this.flagged = true;
        return { status: 'wrong', progress: 0, seeing };
      } else if (!ready && settled > WRONG_MS && !this.flagged) {
        this.flagged = true; // sitting still in the wrong starting handshape
        return { status: 'wrong', progress: 0, seeing };
      }
      if (this.stillSince !== null && settled > SETTLE_MS) this.attemptPath = 0;
      return { status: ready ? 'ready' : 'trying', progress: ready ? 0.25 : 0, seeing };
    }

    if (seeing?.label === target.id) {
      this.lastGood = now;
      this.holdStart ??= now;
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

    // Settled into a sign that isn't the target (counting from the later of
    // "stopped moving" and "last saw the target").
    if (this.stillSince !== null && now - Math.max(this.stillSince, this.lastGood) > WRONG_MS) {
      this.flagged = true;
      return { status: 'wrong', progress: 0, seeing };
    }
    return { status: 'trying', progress: 0, seeing };
  }

  /**
   * Updates the smoothed hand speed and still/moving state. Returns how far the
   * sign's tracked landmark moved this frame, in palm lengths.
   */
  private track(frame: HandFrame | null, now: number, target: SignDef): number {
    this.handSince ??= now;
    if (!frame) {
      // No landmarks to measure (e.g. tests feeding bare results): treat as still.
      this.stillSince ??= now;
      return 0;
    }
    const pts = frame.image.map((p) => ({ x: p.x * frame.aspect, y: p.y }));
    const palm = Math.hypot(pts[LM.MIDDLE_MCP].x - pts[LM.WRIST].x, pts[LM.MIDDLE_MCP].y - pts[LM.WRIST].y) || 1;
    let moved = 0;
    if (this.prev && now > this.prevT) {
      const dt = now - this.prevT;
      let sum = 0;
      for (let i = 0; i < pts.length; i++) sum += Math.hypot(pts[i].x - this.prev[i].x, pts[i].y - this.prev[i].y);
      const inst = sum / pts.length / palm / (dt / 1000);
      const k = 1 - Math.exp(-dt / SPEED_TAU_MS);
      this.speed += (inst - this.speed) * k;
      const lm = MOTION_LANDMARK[target.id] ?? LM.MIDDLE_MCP;
      moved = Math.hypot(pts[lm].x - this.prev[lm].x, pts[lm].y - this.prev[lm].y) / palm;
    }
    this.prev = pts;
    this.prevT = now;
    if (this.speed < STILL_SPEED) {
      this.stillSince ??= now;
    } else {
      this.stillSince = null;
      this.flagged = false;
    }
    return moved;
  }
}
