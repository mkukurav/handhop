/**
 * Glue between hand tracking and the game: takes one HandFrame at a time and
 * says what's being signed.
 */
import { computeFeatures, type HandFeatures } from './features';
import { KnnModel, knnFeatures } from './knn';
import { MotionTracker, makeSample } from './motion';
import { scoreLetters } from './staticRules';
import type { HandFrame, Prediction } from './types';

export type RecognizerMode = 'auto' | 'rules' | 'knn';

/** In auto mode, switch to the trained model once it knows this many letters. */
export const AUTO_KNN_MIN_LABELS = 12;

export interface RecognitionResult {
  hand: boolean;
  features: HandFeatures | null;
  /** Rule-based scores, best first. */
  rules: Prediction[];
  /** Trained k-NN scores, best first (empty if nothing recorded). */
  knn: Prediction[];
  /** Whichever of the two is in use. */
  best: Prediction[];
  source: 'rules' | 'knn';
  /** Motion signs completed on this frame. */
  motion: string[];
  /** The camera frame these results came from (null when no hand). */
  frame?: HandFrame | null;
}

export class Recognizer {
  mode: RecognizerMode = 'auto';
  private motion = new MotionTracker();

  constructor(public readonly knn: KnnModel) {}

  activeSource(): 'rules' | 'knn' {
    if (this.mode === 'rules') return 'rules';
    if (this.mode === 'knn') return 'knn';
    return this.knn.labelCount() >= AUTO_KNN_MIN_LABELS ? 'knn' : 'rules';
  }

  /**
   * @param motionTargets only run these motion detectors (e.g. just the current
   *   target in a game). Omit to run all of them.
   */
  process(frame: HandFrame | null, now: number, motionTargets?: string[]): RecognitionResult {
    const source = this.activeSource();
    if (!frame) {
      this.motion.noHand(now);
      return { hand: false, features: null, rules: [], knn: [], best: [], source, motion: [], frame: null };
    }
    const features = computeFeatures(frame);
    const rules = scoreLetters(features);
    const knn = this.knn.samples.length ? this.knn.predict(knnFeatures(frame, features)) : [];

    this.motion.push(makeSample(frame, features));
    const motion = motionTargets && motionTargets.length === 0 ? [] : this.motion.detect(motionTargets);

    return {
      hand: true,
      features,
      rules,
      knn,
      best: source === 'knn' ? knn : rules,
      source,
      motion,
      frame,
    };
  }

  resetMotion() {
    this.motion.clear();
  }
}
