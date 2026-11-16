/**
 * Connects camera frames → recogniser → matcher for "sign this target" screens
 * (Practice and the runner game). Also handles Keyboard mode.
 */
import { recognizer, settings } from '../app';
import { type MatchState, TargetMatcher } from '../recognition/matcher';
import type { RecognitionResult } from '../recognition/recognizer';
import type { SignDef } from '../recognition/signs';
import { tracker } from '../vision/handTracker';

export interface SignSession {
  setTarget(sign: SignDef | null): void;
  readonly target: SignDef | null;
  destroy(): void;
}

export function createSignSession(opts: {
  holdMs: number;
  onState(state: MatchState, result: RecognitionResult): void;
  onMatch(sign: SignDef): void;
  /** Return false to ignore input (e.g. while paused). */
  active?: () => boolean;
}): SignSession {
  const matcher = new TargetMatcher(opts.holdMs, settings.threshold);
  let fired = false;

  const fire = () => {
    const target = matcher.target;
    if (!target || fired) return;
    fired = true;
    opts.onMatch(target);
  };

  const offFrame = tracker.onFrame((frame, now) => {
    if (opts.active && !opts.active()) return;
    matcher.threshold = settings.threshold;
    const target = matcher.target;
    // Only run the target's motion detector so other movements can't interfere.
    const motionTargets = target?.kind === 'motion' ? [target.id] : [];
    const result = recognizer.process(frame, now, motionTargets);
    const state = matcher.update(result, now);
    opts.onState(state, result);
    if (state.status === 'matched') fire();
  });

  const onKey = (e: KeyboardEvent) => {
    if (!settings.keyboardMode || !matcher.target || e.repeat) return;
    if (opts.active && !opts.active()) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    const t = matcher.target;
    const isLetterKey = t.category === 'letter' && e.key.toUpperCase() === t.id;
    if (isLetterKey || e.key === 'Enter') {
      e.preventDefault();
      matcher.forceMatch();
      fire();
    }
  };
  window.addEventListener('keydown', onKey);

  return {
    setTarget(sign) {
      matcher.setTarget(sign);
      recognizer.resetMotion();
      fired = false;
    },
    get target() {
      return matcher.target;
    },
    destroy() {
      offFrame();
      window.removeEventListener('keydown', onKey);
    },
  };
}
