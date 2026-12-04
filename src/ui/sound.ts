/** Tiny synthesized sound effects (no audio files). */
import { settings } from '../app';

let ctx: AudioContext | null = null;

/** The shared AudioContext (created on first use), or null if audio isn't available. */
export function audioCtx(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
  } catch {
    return null;
  }
  return ctx;
}

function tone(freq: number, duration: number, type: OscillatorType = 'sine', gain = 0.12, slideTo?: number) {
  if (!settings.sound) return;
  const ctx = audioCtx();
  if (!ctx) return;
  try {
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + duration);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration);
  } catch {
    /* audio not available */
  }
}

export const sfx = {
  correct() {
    tone(660, 0.12, 'triangle');
    setTimeout(() => tone(990, 0.18, 'triangle'), 90);
  },
  jump() {
    tone(320, 0.22, 'square', 0.06, 720);
  },
  wrong() {
    tone(220, 0.16, 'square', 0.05);
    setTimeout(() => tone(170, 0.22, 'square', 0.05), 110);
  },
  bump() {
    tone(180, 0.3, 'sawtooth', 0.08, 70);
  },
  gameOver() {
    tone(440, 0.2, 'triangle');
    setTimeout(() => tone(330, 0.2, 'triangle'), 180);
    setTimeout(() => tone(220, 0.35, 'triangle'), 360);
  },
};
