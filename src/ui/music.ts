/**
 * Background music for the runner game, synthesized live with Web Audio.
 * Every track is an original 8-bar loop — no audio files, nothing to license.
 *
 * Uses a lookahead scheduler: a timer wakes every 25 ms and queues any notes
 * due in the next ~120 ms on the audio clock, so timing stays tight even when
 * the main thread is busy with hand tracking.
 */
import { type MusicTrack, settings } from '../app';
import { audioCtx } from './sound';

type Note = number | '-' | '.';
const _ = '-'; // hold previous note
const x = '.'; // rest

const STEPS_PER_BAR = 16; // 16th notes
const LOOKAHEAD_S = 0.12;
const TICK_MS = 25;
const SPEED: Record<typeof settings.difficulty, number> = { easy: 0.88, normal: 1, hard: 1.15 };

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// ---------------------------------------------------------------- instruments

let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

interface ToneOpts {
  type?: OscillatorType;
  gain: number;
  attack?: number;
  /** Low-pass cutoff in Hz (softens bright waves). */
  cutoff?: number;
  /** Adds a second oscillator detuned by this many cents (a fatter, chorused sound). */
  detune?: number;
}

function tone(ctx: AudioContext, midi: number, t: number, dur: number, o: ToneOpts) {
  const attack = o.attack ?? 0.005;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(o.gain, t + attack);
  g.gain.setValueAtTime(o.gain, Math.max(t + attack, t + dur * 0.7));
  g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.02));
  let out: AudioNode = g;
  if (o.cutoff) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = o.cutoff;
    g.connect(lp);
    out = lp;
  }
  out.connect(master!);
  for (const cents of o.detune ? [-o.detune, o.detune] : [0]) {
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'square';
    osc.frequency.setValueAtTime(hz(midi), t);
    osc.detune.value = cents;
    osc.connect(g);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }
}

function noise(ctx: AudioContext, t: number, dur: number, gain: number, filter: BiquadFilterType, freq: number) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.3), ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource();
  const f = ctx.createBiquadFilter();
  const g = ctx.createGain();
  src.buffer = noiseBuf;
  f.type = filter;
  f.frequency.value = freq;
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master!);
  src.start(t);
  src.stop(t + dur + 0.02);
}

const drums = {
  kick(ctx: AudioContext, t: number, gain = 0.22) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    osc.connect(g).connect(master!);
    osc.start(t);
    osc.stop(t + 0.2);
  },
  snare(ctx: AudioContext, t: number, gain = 0.07) {
    noise(ctx, t, 0.14, gain, 'bandpass', 1800);
    tone(ctx, 50, t, 0.06, { type: 'triangle', gain: gain * 0.8 });
  },
  hat(ctx: AudioContext, t: number, gain = 0.02) {
    noise(ctx, t, 0.035, gain, 'highpass', 7000);
  },
};

/** Plays the 8th-note melody line at this step (holds extend the previous note). */
function melody(ctx: AudioContext, line: Note[][], s: number, t: number, stepDur: number, o: ToneOpts) {
  const inBar = s % STEPS_PER_BAR;
  if (inBar % 2) return;
  const bar = line[Math.floor(s / STEPS_PER_BAR) % line.length];
  const i = inBar / 2;
  const n = bar[i];
  if (typeof n !== 'number') return;
  let len = 1;
  while (i + len < bar.length && bar[i + len] === _) len++;
  tone(ctx, n, t, stepDur * len * 2 * 0.92, o);
}

// ---------------------------------------------------------------- tracks

interface Track {
  name: string;
  description: string;
  /** Tempo at Normal difficulty. */
  bpm: number;
  bars: number;
  play(ctx: AudioContext, s: number, t: number, stepDur: number): void;
}

/** Drive: synthwave — pulsing filtered bass, wide pads, four-on-the-floor. */
const DRIVE_LEAD: Note[][] = [
  [76, _, _, _, 74, _, 72, _], // Am
  [72, _, _, _, 69, _, _, _], // F
  [67, _, 72, _, 76, _, 79, _], // C
  [74, _, _, _, 71, _, x, x], // G
  [76, _, _, 79, _, _, 81, _], // Am
  [77, _, _, _, 76, _, 72, _], // F
  [76, _, _, _, 79, _, 84, _], // C
  [83, _, _, _, 79, _, x, x], // G
];
const DRIVE_CHORDS: { bass: number; pad: number[] }[] = [
  { bass: 45, pad: [57, 60, 64] }, // Am
  { bass: 41, pad: [53, 57, 60] }, // F
  { bass: 48, pad: [55, 60, 64] }, // C
  { bass: 43, pad: [55, 59, 62] }, // G
];

/** Chill: mellow 7th chords, soft keys and a lazy pentatonic tune. */
const CHILL_LEAD: Note[][] = [
  [x, x, 69, _, 72, _, 76, _], // Fmaj7
  [74, _, _, _, _, _, x, x], // Em7
  [x, x, 69, _, 72, _, 74, _], // Dm7
  [71, _, _, _, 67, _, x, x], // Cmaj7
  [x, x, 76, _, 79, _, 81, _],
  [79, _, 76, _, 74, _, x, x],
  [x, x, 72, _, 74, _, 77, _],
  [76, _, _, _, _, _, x, x],
];
const CHILL_CHORDS: { bass: number; keys: number[] }[] = [
  { bass: 41, keys: [53, 57, 60, 64] }, // Fmaj7
  { bass: 40, keys: [52, 55, 59, 62] }, // Em7
  { bass: 38, keys: [50, 53, 57, 60] }, // Dm7
  { bass: 36, keys: [48, 52, 55, 59] }, // Cmaj7
];

/** Quest: minor-key arcade adventure — heroic lead over a galloping bass. */
const QUEST_LEAD: Note[][] = [
  [74, _, 69, _, 74, 77, _, 76], // Dm
  [74, _, 70, _, 65, _, 70, _], // Bb
  [72, _, 67, _, 72, 76, _, 74], // C
  [73, _, _, _, 69, _, x, x], // A
  [77, _, 76, 74, _, 72, 74, _], // Dm
  [70, _, 72, 74, _, 77, _, _], // Bb
  [79, _, 77, 76, _, 74, 72, _], // C
  [73, _, 76, _, 81, _, x, x], // A
];
const QUEST_CHORDS: { bass: number; arp: number[] }[] = [
  { bass: 38, arp: [62, 65, 69, 74] }, // Dm
  { bass: 34, arp: [62, 65, 70, 74] }, // Bb
  { bass: 36, arp: [64, 67, 72, 76] }, // C
  { bass: 33, arp: [61, 64, 69, 73] }, // A
];

/** Bouncy: the original sunny major-key chiptune. */
const BOUNCY_LEAD: Note[][] = [
  [76, 79, 84, 79, 76, _, 79, _], // C
  [74, 79, 83, 79, 74, _, 71, _], // G
  [72, 76, 81, 76, 72, _, 76, _], // Am
  [77, 81, 84, 81, 79, _, _, x], // F
  [84, 83, 84, 79, 76, 79, 84, _], // C
  [83, 81, 83, 79, 74, 79, 83, _], // G
  [81, 79, 77, 81, 84, _, 81, _], // F
  [79, _, 83, _, 86, _, _, x], // G
];
const BOUNCY_CHORDS: [number, number, number][] = [
  [36, 64, 67], [43, 62, 67], [45, 60, 64], [41, 60, 65],
  [36, 64, 67], [43, 62, 71], [41, 65, 69], [43, 62, 71],
];

export const TRACKS: Record<MusicTrack, Track> = {
  drive: {
    name: 'Drive',
    description: 'Synthwave: pulsing bass and a steady beat.',
    bpm: 112,
    bars: 8,
    play(ctx, s, t, d) {
      const bar = Math.floor(s / STEPS_PER_BAR) % 8;
      const inBar = s % STEPS_PER_BAR;
      const c = DRIVE_CHORDS[bar % 4];
      if (inBar === 0) for (const n of c.pad) tone(ctx, n, t, d * 16, { type: 'sawtooth', gain: 0.018, attack: 0.25, cutoff: 1400, detune: 9 });
      if (inBar % 2 === 0) tone(ctx, c.bass, t, d * 1.6, { type: 'sawtooth', gain: 0.11, cutoff: 650 });
      if (bar >= 4) tone(ctx, c.pad[inBar % 3] + 24, t, d * 0.8, { type: 'square', gain: 0.008, cutoff: 3000 });
      melody(ctx, DRIVE_LEAD, s, t, d, { type: 'sawtooth', gain: 0.045, cutoff: 2400, detune: 7, attack: 0.02 });
      if (inBar % 4 === 0) drums.kick(ctx, t, 0.24);
      if (inBar === 4 || inBar === 12) drums.snare(ctx, t, 0.07);
      drums.hat(ctx, t, inBar % 2 ? 0.01 : 0.018);
    },
  },
  chill: {
    name: 'Chill',
    description: 'Mellow keys and a laid-back beat.',
    bpm: 92,
    bars: 8,
    play(ctx, s, t, d) {
      const bar = Math.floor(s / STEPS_PER_BAR) % 8;
      const inBar = s % STEPS_PER_BAR;
      const c = CHILL_CHORDS[bar % 4];
      if (inBar === 0) for (const n of c.keys) tone(ctx, n, t, d * 16, { type: 'sine', gain: 0.035, attack: 0.35 });
      if (inBar === 0 || inBar === 6) for (const n of c.keys) tone(ctx, n + 12, t, d * 3, { type: 'triangle', gain: 0.018, cutoff: 2000 });
      if (inBar === 0 || inBar === 10) tone(ctx, c.bass, t, d * 5, { type: 'triangle', gain: 0.2 });
      melody(ctx, CHILL_LEAD, s, t, d, { type: 'sine', gain: 0.07, attack: 0.02 });
      if (inBar === 0 || inBar === 10) drums.kick(ctx, t, 0.16);
      if (inBar === 4 || inBar === 12) drums.snare(ctx, t, 0.035);
      if (inBar % 2 === 0) drums.hat(ctx, t, 0.01);
    },
  },
  quest: {
    name: 'Quest',
    description: 'Heroic arcade adventure in a minor key.',
    bpm: 140,
    bars: 8,
    play(ctx, s, t, d) {
      const bar = Math.floor(s / STEPS_PER_BAR) % 8;
      const inBar = s % STEPS_PER_BAR;
      const c = QUEST_CHORDS[bar % 4];
      // Galloping bass: long-short-short.
      if (inBar % 4 !== 1) tone(ctx, c.bass + (inBar % 8 >= 4 ? 12 : 0), t, d * 0.9, { type: 'triangle', gain: 0.17 });
      tone(ctx, c.arp[inBar % 4], t, d * 0.7, { type: 'square', gain: 0.009, cutoff: 2500 });
      melody(ctx, QUEST_LEAD, s, t, d, { type: 'square', gain: 0.04, cutoff: 3200 });
      if (inBar === 0 || inBar === 8) drums.kick(ctx, t, 0.2);
      if (inBar === 4 || inBar === 12) drums.snare(ctx, t, 0.06);
      if (inBar % 2 === 0) drums.hat(ctx, t, 0.016);
    },
  },
  bouncy: {
    name: 'Bouncy',
    description: 'Sunny, cartoony chiptune.',
    bpm: 136,
    bars: 8,
    play(ctx, s, t, d) {
      const bar = Math.floor(s / STEPS_PER_BAR) % 8;
      const inBar = s % STEPS_PER_BAR;
      const [root, third, fifth] = BOUNCY_CHORDS[bar];
      melody(ctx, BOUNCY_LEAD, s, t, d, { type: 'square', gain: 0.045 });
      if (inBar % 2 === 0) tone(ctx, root + (inBar % 4 === 0 ? 0 : 12), t, d * 1.8, { type: 'triangle', gain: 0.16 });
      tone(ctx, [third, fifth, third + 12, fifth][inBar % 4], t, d * 0.8, { type: 'square', gain: 0.012 });
      if (inBar % 8 === 0) drums.kick(ctx, t);
      if (inBar % 2 === 0) drums.hat(ctx, t, inBar % 4 === 2 ? 0.05 : 0.025);
    },
  },
};

export const TRACK_IDS = Object.keys(TRACKS) as MusicTrack[];

// ---------------------------------------------------------------- transport

let timer = 0;
let step = 0;
let nextTime = 0;
let speed = 1;
/** Track being auditioned from Settings (overrides the saved choice while set). */
let previewing: MusicTrack | null = null;
/** Whether the preview started the transport (so stopping it should stop the music). */
let previewOwnsTransport = false;

const currentTrack = (): Track | null => {
  const id = previewing ?? settings.music;
  return id === 'off' ? null : (TRACKS[id] ?? null);
};

function tick() {
  const ctx = audioCtx();
  if (!ctx) return;
  while (nextTime < ctx.currentTime + LOOKAHEAD_S) {
    const track = currentTrack();
    // Switched off mid-run: keep time but play nothing, so it can come straight back.
    const stepDur = 60 / ((track?.bpm ?? 120) * speed) / 4;
    if (track) track.play(ctx, step, nextTime, stepDur);
    nextTime += stepDur;
    step++;
  }
}

function startTransport(): boolean {
  const ctx = audioCtx();
  if (!ctx) return false;
  void ctx.resume();
  if (timer) return true;
  if (!master) {
    master = ctx.createGain();
    master.connect(ctx.destination);
  }
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setValueAtTime(0.5, ctx.currentTime);
  nextTime = ctx.currentTime + 0.05;
  tick();
  timer = window.setInterval(tick, TICK_MS);
  return true;
}

function stopTransport() {
  if (!timer) return;
  clearInterval(timer);
  timer = 0;
  const ctx = audioCtx();
  if (ctx && master) {
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(master.gain.value, t);
    master.gain.linearRampToValueAtTime(0, t + 0.15);
  }
}

export const music = {
  /** Start (or resume) the game music. Call from a user gesture so audio is allowed. */
  start(difficulty: typeof settings.difficulty = settings.difficulty) {
    speed = SPEED[difficulty];
    previewOwnsTransport = false;
    startTransport();
  },
  /** Stop after a short fade. The next start picks up where it left off. */
  stop() {
    previewing = null;
    previewOwnsTransport = false;
    stopTransport();
  },
  /** Start the loop over from bar 1 (for a fresh run). */
  rewind() {
    step = 0;
  },
  /** Audition a track (from Settings). Keeps any game music's position if it's already playing. */
  preview(id: MusicTrack) {
    if (!previewing) {
      previewOwnsTransport = !timer;
      if (previewOwnsTransport) {
        step = 0;
        speed = 1;
      }
    }
    previewing = id;
    startTransport();
  },
  stopPreview() {
    if (!previewing) return;
    previewing = null;
    if (previewOwnsTransport) stopTransport();
    previewOwnsTransport = false;
  },
  get previewing() {
    return previewing;
  },
};
