/**
 * A tiny trainable classifier: k-nearest-neighbours over hand landmarks.
 *
 * On the Train screen you record ~30 frames per letter. To classify a new
 * frame we find the k most similar recorded frames and let them vote.
 * Samples live in localStorage and can be exported/imported as JSON so the
 * team can pool recordings from many volunteers (see public/data/).
 */
import type { HandFeatures } from './features';
import { dist, low, median } from './math';
import { FINGER_NAMES, type HandFrame, LM, type Prediction } from './types';

/** Bump when knnFeatures() changes so old recordings aren't mixed with new ones. */
export const FEATURE_VERSION = 1;
const STORAGE_KEY = 'handhop.samples.v1';

export interface Sample {
  label: string;
  f: number[];
}

export interface SampleFile {
  app: 'handhop';
  featureVersion: number;
  createdAt: string;
  samples: Sample[];
}

/**
 * Feature vector: every landmark relative to the wrist, divided by palm size
 * (so hand size and distance don't matter), plus finger bends. Left hands are
 * mirrored so they match right-hand recordings. Orientation is kept on purpose:
 * G/H vs U, and P/Q, differ mainly by which way the hand points.
 */
export function knnFeatures(frame: HandFrame, f: HandFeatures): number[] {
  const w = frame.world;
  const o = w[LM.WRIST];
  const palm = dist(o, w[LM.MIDDLE_MCP]) || 1e-6;
  const mirror = frame.handedness === 'Left' ? -1 : 1;
  const out: number[] = [];
  for (let i = 1; i < 21; i++) {
    out.push(
      (mirror * (w[i].x - o.x)) / palm,
      (w[i].y - o.y) / palm,
      (0.5 * (w[i].z - o.z)) / palm, // depth is noisier, so it counts half
    );
  }
  for (const n of FINGER_NAMES) out.push(f.flex[n] / 2);
  return out.map((x) => Math.round(x * 1000) / 1000);
}

function euclid(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s);
}

export class KnnModel {
  samples: Sample[] = [];
  k = 5;
  private typicalGap: number | null = null;
  private listeners = new Set<() => void>();

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private changed() {
    this.typicalGap = null;
    this.save();
    this.listeners.forEach((fn) => fn());
  }

  add(label: string, f: number[]) {
    this.samples.push({ label, f });
    this.changed();
  }

  addMany(samples: Sample[]) {
    this.samples.push(...samples);
    this.changed();
  }

  clear(label?: string) {
    this.samples = label ? this.samples.filter((s) => s.label !== label) : [];
    this.changed();
  }

  counts(): Record<string, number> {
    const c: Record<string, number> = {};
    for (const s of this.samples) c[s.label] = (c[s.label] ?? 0) + 1;
    return c;
  }

  labelCount(): number {
    return Object.keys(this.counts()).length;
  }

  /**
   * How far apart same-letter recordings typically are. Used to say
   * "this frame isn't close to anything we've recorded" → low confidence.
   */
  private gap(): number {
    if (this.typicalGap !== null) return this.typicalGap;
    const sample = this.samples.filter((_, i) => i % Math.ceil(this.samples.length / 200) === 0);
    const nearest = sample.map((s) => {
      let best = Infinity;
      for (const o of this.samples) {
        if (o === s || o.label !== s.label) continue;
        best = Math.min(best, euclid(s.f, o.f));
      }
      return best;
    });
    this.typicalGap = median(nearest.filter(Number.isFinite)) || 0.3;
    return this.typicalGap;
  }

  predict(f: number[]): Prediction[] {
    if (this.samples.length === 0) return [];
    const nearest = this.samples
      .map((s) => ({ label: s.label, d: euclid(f, s.f) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, this.k);

    const votes: Record<string, number> = {};
    let total = 0;
    for (const n of nearest) {
      const w = 1 / (n.d + 1e-3);
      votes[n.label] = (votes[n.label] ?? 0) + w;
      total += w;
    }
    // Far from every recording → probably not any letter we know.
    const g = this.gap();
    const familiarity = low(nearest[0].d, 3 * g, 6 * g);
    return Object.entries(votes)
      .map(([label, w]) => ({ label, score: (w / total) * familiarity }))
      .sort((a, b) => b.score - a.score);
  }

  toFile(): SampleFile {
    return {
      app: 'handhop',
      featureVersion: FEATURE_VERSION,
      createdAt: new Date().toISOString(),
      samples: this.samples,
    };
  }

  /** Returns how many samples were imported. Throws on an incompatible file. */
  importFile(data: unknown): number {
    const file = data as Partial<SampleFile>;
    if (!file || file.app !== 'handhop' || !Array.isArray(file.samples)) {
      throw new Error('Not a HandHop samples file.');
    }
    if (file.featureVersion !== FEATURE_VERSION) {
      throw new Error(
        `Samples were recorded with feature version ${file.featureVersion}, this app uses ${FEATURE_VERSION}.`,
      );
    }
    const valid = file.samples.filter(
      (s) => typeof s.label === 'string' && Array.isArray(s.f) && s.f.length === this.dim(),
    );
    this.addMany(valid);
    return valid.length;
  }

  dim(): number {
    return 20 * 3 + FINGER_NAMES.length;
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.toFile()));
    } catch {
      /* storage full or unavailable — recordings stay in memory */
    }
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const file = JSON.parse(raw) as SampleFile;
      if (file.featureVersion === FEATURE_VERSION) this.samples = file.samples ?? [];
    } catch {
      /* ignore corrupt storage */
    }
  }

  /** Load the team's shared recordings bundled at public/data/samples.json, if any. */
  async loadBundled(url: string): Promise<number> {
    if (this.samples.length > 0) return 0; // user's own recordings take priority
    try {
      const res = await fetch(url);
      if (!res.ok) return 0;
      return this.importFile(await res.json());
    } catch {
      return 0;
    }
  }
}
