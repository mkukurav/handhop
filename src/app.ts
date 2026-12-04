/**
 * App-wide shared state: settings, the trained model, and the recogniser.
 */
import { KnnModel } from './recognition/knn';
import { Recognizer, type RecognizerMode } from './recognition/recognizer';

export type MusicTrack = 'drive' | 'chill' | 'quest' | 'bouncy';

export interface Settings {
  /** Which recogniser to use for static letters. */
  recognizer: RecognizerMode;
  /** Show what the recogniser sees + scores (for development). */
  showDebug: boolean;
  /** Press the letter key (or Enter) to fake a correct sign. For testing without a camera. */
  keyboardMode: boolean;
  /** Minimum score to count a static sign. */
  threshold: number;
  sound: boolean;
  /** Background music during the runner game. */
  music: MusicTrack | 'off';
  /** Runner game speed. */
  difficulty: 'easy' | 'normal' | 'hard';
}

const SETTINGS_KEY = 'handhop.settings.v1';
const DEFAULTS: Settings = {
  recognizer: 'auto',
  showDebug: false,
  keyboardMode: false,
  threshold: 0.55,
  sound: true,
  music: 'drive',
  difficulty: 'normal',
};

function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
    // `music` used to be an on/off switch.
    if (typeof saved.music === 'boolean') saved.music = saved.music ? DEFAULTS.music : 'off';
    return { ...DEFAULTS, ...saved };
  } catch {
    return { ...DEFAULTS };
  }
}

export const settings: Settings = loadSettings();

export function saveSettings(patch: Partial<Settings>) {
  Object.assign(settings, patch);
  recognizer.mode = settings.recognizer;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
}

export const knn = new KnnModel();
knn.load();

export const recognizer = new Recognizer(knn);
recognizer.mode = settings.recognizer;

/** Load the team's shared recordings (public/data/samples.json) if the user has none yet. */
export const bundledSamplesLoaded = knn.loadBundled(`${import.meta.env.BASE_URL}data/samples.json`);

/** Best scores are kept separately for each difficulty. */
const bestKey = () => `handhop.best.v1.${settings.difficulty}`;
export function getBestScore(): number {
  try {
    return Number(localStorage.getItem(bestKey())) || 0;
  } catch {
    return 0;
  }
}
export function setBestScore(score: number) {
  try {
    localStorage.setItem(bestKey(), String(score));
  } catch {
    /* ignore */
  }
}
