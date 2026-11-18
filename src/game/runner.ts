/**
 * The runner game. Hop runs to the right; crates with letters/signs roll in.
 * Sign the letter on the nearest crate to make Hop jump and smash it.
 * Let a crate reach Hop un-signed and you lose a heart.
 *
 * Pure canvas drawing, no assets. Everything is in a fixed 960×400 world that
 * the canvas scales to fit.
 */
import type { SignDef } from '../recognition/signs';
import { shuffle } from '../ui/dom';
import { sfx } from '../ui/sound';
import { FLIP_S, flipAngle } from '../recognition/easterEgg';

export const WORLD_W = 960;
export const WORLD_H = 400;
const GROUND = 330;
const HOP_X = 170;
const GRAVITY = 1700;
const JUMP_V = 640; // ≈120 px high, ≈0.75 s in the air
const BLOCK_H = 70;
const LIVES = 3;

export type Difficulty = 'easy' | 'normal' | 'hard';

/**
 * Difficulty = how fast the level moves. Time per crate ≈ spacing / speed.
 * Speed is in px/s (the world is 960 px wide) and grows with every cleared crate.
 */
export const DIFFICULTIES: Record<
  Difficulty,
  { label: string; blurb: string; startSpeed: number; maxSpeed: number; speedUpPerClear: number; spacing: number }
> = {
  easy: { label: 'Easy', blurb: 'about 7 seconds per sign', startSpeed: 58, maxSpeed: 120, speedUpPerClear: 1.03, spacing: 420 },
  normal: { label: 'Normal', blurb: 'about 5 seconds per sign', startSpeed: 80, maxSpeed: 180, speedUpPerClear: 1.04, spacing: 400 },
  hard: { label: 'Hard', blurb: 'about 3 seconds per sign', startSpeed: 125, maxSpeed: 280, speedUpPerClear: 1.05, spacing: 380 },
};

interface Block {
  x: number;
  w: number;
  sign: SignDef;
  state: 'pending' | 'cleared' | 'hit';
  age: number;
}
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
}
interface Floater {
  x: number;
  y: number;
  text: string;
  life: number;
  color: string;
}

export interface RunnerStats {
  score: number;
  streak: number;
  bestStreak: number;
  lives: number;
  cleared: number;
}

export interface RunnerResult extends RunnerStats {
  missed: SignDef[];
}

export interface RunnerEvents {
  onTarget(sign: SignDef | null): void;
  onStats(stats: RunnerStats): void;
  /** A crate reached Hop without being signed. */
  onMiss(sign: SignDef): void;
  onGameOver(result: RunnerResult): void;
}

const FONT = '"SF Pro Rounded", ui-rounded, "Nunito", system-ui, sans-serif';

export class RunnerGame {
  state: 'ready' | 'playing' | 'paused' | 'over' = 'ready';

  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private last = 0;
  private time = 0;
  private scrollX = 0;
  private shake = 0;
  private tuning = DIFFICULTIES.normal;
  private speed = DIFFICULTIES.normal.startSpeed;
  private untilSpawn = 0;
  private bag: SignDef[] = [];
  private lastSign: SignDef | null = null;
  private blocks: Block[] = [];
  private particles: Particle[] = [];
  private floaters: Floater[] = [];
  private target: Block | null = null;
  private hop = { lift: 0, vy: 0, squash: 0, hurt: 0, phase: 0 };
  /** Seconds into a backflip, or null when not flipping. */
  private flipT: number | null = null;
  private stats: RunnerStats = { score: 0, streak: 0, bestStreak: 0, lives: LIVES, cleared: 0 };
  private missed: SignDef[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private deck: SignDef[],
    private ev: RunnerEvents,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.resize();
    this.raf = requestAnimationFrame(this.frame);
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = WORLD_W * dpr;
    this.canvas.height = WORLD_H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setDifficulty(d: Difficulty) {
    this.tuning = DIFFICULTIES[d];
  }

  setDeck(deck: SignDef[]) {
    this.deck = deck;
    this.bag = [];
  }

  start() {
    this.blocks = [];
    this.particles = [];
    this.floaters = [];
    this.bag = [];
    this.lastSign = null;
    this.missed = [];
    this.target = null;
    this.speed = this.tuning.startSpeed;
    this.stats = { score: 0, streak: 0, bestStreak: 0, lives: LIVES, cleared: 0 };
    this.hop = { lift: 0, vy: 0, squash: 0, hurt: 0, phase: 0 };
    this.flipT = null;
    this.spawnBlock(WORLD_W + 20);
    this.untilSpawn = this.tuning.spacing;
    this.state = 'playing';
    this.ev.onStats({ ...this.stats });
    this.updateTarget();
  }

  pause() {
    if (this.state === 'playing') this.state = 'paused';
  }

  resume() {
    if (this.state === 'paused') {
      this.state = 'playing';
      this.last = 0;
    }
  }

  destroy() {
    cancelAnimationFrame(this.raf);
  }

  /** Easter egg: Hop does a backflip. Purely for show, it doesn't clear crates. */
  flip() {
    if (this.state === 'paused' || this.flipT !== null) return;
    if (this.hop.lift > -2) this.hop.vy = -JUMP_V * 1.05;
    this.flipT = 0;
    sfx.jump();
    this.floaters.push({ x: HOP_X + 40, y: GROUND - 205, text: 'rude!', life: 1.2, color: '#c4492a' });
  }

  /** The learner signed the current target correctly. */
  signCorrect(): boolean {
    const b = this.target;
    if (this.state !== 'playing' || !b) return false;
    b.state = 'cleared';
    b.age = 0;
    this.jump();
    this.burst(b.x, GROUND - BLOCK_H / 2);

    const s = this.stats;
    s.streak++;
    s.bestStreak = Math.max(s.bestStreak, s.streak);
    s.cleared++;
    const points = 10 + 2 * Math.min(s.streak - 1, 10);
    s.score += points;
    this.floaters.push({ x: b.x, y: GROUND - BLOCK_H - 10, text: `+${points}`, life: 1, color: '#ff7a45' });
    if (s.streak > 0 && s.streak % 5 === 0) {
      this.floaters.push({ x: HOP_X, y: GROUND - 120, text: `${s.streak} in a row!`, life: 1.4, color: '#1aa39a' });
    }
    this.speed = Math.min(this.tuning.maxSpeed, this.speed * this.tuning.speedUpPerClear);
    sfx.correct();
    this.ev.onStats({ ...s });
    this.updateTarget();
    return true;
  }

  // -------------------------------------------------------------------------

  private frame = (t: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = this.last ? Math.min(0.05, (t - this.last) / 1000) : 0;
    this.last = t;
    if (this.state === 'playing') this.update(dt);
    else if (this.state !== 'paused') this.updateEffects(dt, false);
    this.draw();
  };

  private nextSign(): SignDef {
    if (this.bag.length === 0) {
      this.bag = shuffle(this.deck);
      if (this.bag.length > 1 && this.bag[0] === this.lastSign) this.bag.push(this.bag.shift()!);
    }
    const s = this.bag.shift()!;
    this.lastSign = s;
    return s;
  }

  private spawnBlock(x: number) {
    const sign = this.nextSign();
    let w = 72;
    if (sign.category === 'word') {
      this.ctx.font = `800 22px ${FONT}`;
      w = Math.max(72, this.ctx.measureText(sign.label).width + 28);
    }
    this.blocks.push({ x: x + w / 2, w, sign, state: 'pending', age: 0 });
  }

  private jump() {
    if (this.hop.lift > -2) {
      this.hop.vy = -JUMP_V;
      sfx.jump();
    } else {
      this.hop.vy = Math.min(this.hop.vy, -JUMP_V * 0.7); // little double-hop if already airborne
    }
  }

  private update(dt: number) {
    this.time += dt;
    const dx = this.speed * dt;
    this.scrollX += dx;

    this.untilSpawn -= dx;
    if (this.untilSpawn <= 0) {
      this.spawnBlock(WORLD_W + 20);
      this.untilSpawn += this.tuning.spacing;
    }

    for (const b of this.blocks) {
      b.x -= dx;
      b.age += dt;
      if (b.state === 'pending' && b.x - b.w / 2 <= HOP_X + 24) this.hitBy(b);
      if (this.state !== 'playing') return;
    }
    this.blocks = this.blocks.filter((b) => b.x > -120 && !(b.state !== 'pending' && b.age > 1.2));
    this.updateEffects(dt, true);
    this.updateTarget();
  }

  private updateEffects(dt: number, running: boolean) {
    const hop = this.hop;
    if (running) hop.phase += dt * (6 + this.speed / 30);
    else this.time += dt;
    hop.vy += GRAVITY * dt;
    hop.lift += hop.vy * dt;
    if (hop.lift >= 0) {
      if (hop.vy > 300) hop.squash = 1;
      hop.lift = 0;
      hop.vy = 0;
    }
    hop.squash = Math.max(0, hop.squash - dt * 5);
    if (this.flipT !== null) {
      this.flipT += dt;
      if (this.flipT >= FLIP_S) this.flipT = null;
    }
    hop.hurt = Math.max(0, hop.hurt - dt);
    this.shake = Math.max(0, this.shake - dt * 30);

    for (const p of this.particles) {
      p.vy += 900 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const f of this.floaters) {
      f.y -= 45 * dt;
      f.life -= dt;
    }
    this.floaters = this.floaters.filter((f) => f.life > 0);
    for (const b of this.blocks) if (!running) b.age += dt;
  }

  private hitBy(b: Block) {
    b.state = 'hit';
    b.age = 0;
    const s = this.stats;
    s.lives--;
    s.streak = 0;
    this.missed.push(b.sign);
    this.hop.hurt = 0.9;
    this.shake = 10;
    sfx.bump();
    this.ev.onMiss(b.sign);
    this.ev.onStats({ ...s });
    if (s.lives <= 0) {
      this.state = 'over';
      this.target = null;
      this.ev.onTarget(null);
      sfx.gameOver();
      this.ev.onGameOver({ ...s, missed: [...this.missed] });
    }
  }

  private updateTarget() {
    const next = this.blocks.find((b) => b.state === 'pending' && b.x - b.w / 2 < WORLD_W - 10) ?? null;
    if (next !== this.target) {
      this.target = next;
      this.ev.onTarget(next?.sign ?? null);
    }
  }

  private burst(x: number, y: number) {
    const colors = ['#ffd166', '#ff7a45', '#1aa39a', '#f6c06b', '#ffffff'];
    for (let i = 0; i < 22; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 40,
        y: y + (Math.random() - 0.5) * 40,
        vx: (Math.random() - 0.5) * 460,
        vy: -120 - Math.random() * 380,
        life: 0.6 + Math.random() * 0.4,
        max: 1,
        color: colors[i % colors.length],
        size: 3 + Math.random() * 5,
      });
    }
  }

  // -------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------

  private draw() {
    const ctx = this.ctx;
    ctx.save();
    if (this.shake > 0) ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    this.drawBackground();
    for (const b of this.blocks) this.drawBlock(b, b === this.target);
    drawHop(ctx, HOP_X, GROUND, {
      ...this.hop,
      t: this.time,
      running: this.state === 'playing',
      spin: this.flipT === null ? 0 : flipAngle(this.flipT / FLIP_S),
    });
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of this.floaters) {
      ctx.globalAlpha = Math.min(1, f.life * 2);
      ctx.font = `800 24px ${FONT}`;
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'white';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();
  }

  private drawBackground() {
    const ctx = this.ctx;
    const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
    sky.addColorStop(0, '#9fd8ff');
    sky.addColorStop(1, '#fff1d6');
    ctx.fillStyle = sky;
    ctx.fillRect(-20, -20, WORLD_W + 40, WORLD_H + 40);

    // Sun
    ctx.fillStyle = 'rgba(255, 214, 102, 0.35)';
    ctx.beginPath();
    ctx.arc(820, 78, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(820, 78, 42, 0, Math.PI * 2);
    ctx.fill();

    // Clouds
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    const cloudShift = this.scrollX * 0.15 + this.time * 6;
    for (let i = 0; i < 4; i++) {
      const span = WORLD_W + 240;
      const x = ((i * 290 + 80 - cloudShift) % span + span) % span - 120;
      const y = 60 + ((i * 53) % 70);
      cloud(ctx, x, y, 1 - (i % 2) * 0.25);
    }

    hills(ctx, this.scrollX * 0.25, GROUND - 40, 46, 0.006, '#b6e3b2');
    hills(ctx, this.scrollX * 0.55, GROUND - 6, 30, 0.011, '#86cf86');

    // Ground
    ctx.fillStyle = '#d9a066';
    ctx.fillRect(-20, GROUND, WORLD_W + 40, WORLD_H - GROUND + 20);
    ctx.fillStyle = '#6cbf5a';
    ctx.fillRect(-20, GROUND - 2, WORLD_W + 40, 16);
    ctx.fillStyle = '#c48a52';
    const off = this.scrollX % 64;
    for (let x = -off; x < WORLD_W + 64; x += 64) {
      ctx.fillRect(x, GROUND + 34, 26, 6);
      ctx.fillRect(x + 32, GROUND + 52, 18, 5);
    }
  }

  private drawBlock(b: Block, isTarget: boolean) {
    const ctx = this.ctx;
    const h = BLOCK_H;
    ctx.save();
    ctx.translate(b.x, GROUND - h / 2);
    if (b.state === 'cleared') {
      const k = b.age / 0.3;
      if (k >= 1) return ctx.restore();
      ctx.globalAlpha = 1 - k;
      ctx.scale(1 + k * 0.5, 1 + k * 0.5);
    } else if (b.state === 'hit') {
      ctx.globalAlpha = Math.max(0, 1 - b.age);
      ctx.translate(-b.age * 80, b.age * b.age * 300);
      ctx.rotate(-b.age * 2);
    }
    if (isTarget) {
      ctx.shadowColor = 'rgba(255, 122, 69, 0.9)';
      ctx.shadowBlur = 16 + 8 * Math.sin(this.time * 6);
    }
    ctx.fillStyle = b.state === 'hit' ? '#b9b2a8' : '#f6c06b';
    ctx.strokeStyle = b.state === 'hit' ? '#8d867c' : isTarget ? '#ff7a45' : '#c98a3a';
    ctx.lineWidth = isTarget ? 5 : 4;
    ctx.beginPath();
    ctx.roundRect(-b.w / 2, -h / 2, b.w, h, 10);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(160, 100, 40, 0.25)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-b.w / 2 + 8, -h / 6);
    ctx.lineTo(b.w / 2 - 8, -h / 6);
    ctx.moveTo(-b.w / 2 + 8, h / 6);
    ctx.lineTo(b.w / 2 - 8, h / 6);
    ctx.stroke();

    ctx.fillStyle = '#5a3511';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = b.sign.category === 'word' ? `800 22px ${FONT}` : `800 42px ${FONT}`;
    ctx.fillText(b.sign.label, 0, 2);
    ctx.restore();

    if (isTarget && b.state === 'pending') {
      const y = GROUND - h - 22 + Math.sin(this.time * 5) * 4;
      ctx.fillStyle = '#ff7a45';
      ctx.beginPath();
      ctx.moveTo(b.x - 11, y - 10);
      ctx.lineTo(b.x + 11, y - 10);
      ctx.lineTo(b.x, y + 4);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function cloud(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.beginPath();
  ctx.arc(x, y, 22 * s, 0, Math.PI * 2);
  ctx.arc(x + 26 * s, y - 10 * s, 26 * s, 0, Math.PI * 2);
  ctx.arc(x + 54 * s, y, 20 * s, 0, Math.PI * 2);
  ctx.rect(x, y, 54 * s, 20 * s);
  ctx.fill();
}

function hills(ctx: CanvasRenderingContext2D, shift: number, base: number, amp: number, freq: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-20, GROUND + 10);
  for (let x = -20; x <= WORLD_W + 20; x += 12) {
    const t = (x + shift) * freq;
    ctx.lineTo(x, base - amp * (0.6 * Math.sin(t) + 0.4 * Math.sin(t * 2.3 + 1)));
  }
  ctx.lineTo(WORLD_W + 20, GROUND + 10);
  ctx.closePath();
  ctx.fill();
}

/** Hop, the HandHop mascot. Drawn with plain shapes so it scales anywhere. */
export function drawHop(
  ctx: CanvasRenderingContext2D,
  x: number,
  groundY: number,
  o: {
    lift: number;
    vy: number;
    squash: number;
    hurt: number;
    phase: number;
    t: number;
    running?: boolean;
    /** Rotation around the body, in radians (for flips). */
    spin?: number;
  },
) {
  const air = o.lift < -1;
  const bob = air || !o.running ? Math.sin(o.t * 3) * (o.running ? 0 : 1.5) : -Math.abs(Math.sin(o.phase)) * 4;
  const sx = 1 + o.squash * 0.18;
  const sy = 1 - o.squash * 0.18;

  ctx.save();
  // Shadow
  const shadow = Math.max(0.4, 1 + o.lift / 200);
  ctx.fillStyle = 'rgba(40, 30, 20, 0.15)';
  ctx.beginPath();
  ctx.ellipse(x, groundY + 3, 26 * shadow, 6 * shadow, 0, 0, Math.PI * 2);
  ctx.fill();

  if (o.hurt > 0 && Math.floor(o.hurt * 14) % 2 === 0) ctx.globalAlpha = 0.4;
  ctx.translate(x, groundY - 30 + o.lift + bob);
  if (o.spin) ctx.rotate(o.spin);
  ctx.scale(sx, sy);

  // Feet
  const swing = air || !o.running ? 0 : Math.sin(o.phase) * 7;
  ctx.fillStyle = '#e8673a';
  ctx.beginPath();
  ctx.ellipse(-10 + swing, 25, 10, 5.5, 0, 0, Math.PI * 2);
  ctx.ellipse(12 - swing, 25, 10, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Ears (flop with vertical speed)
  const tilt = -0.35 + Math.max(-0.4, Math.min(0.5, o.vy / 1400));
  const ear = (ex: number, ey: number, a: number) => {
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(a);
    ctx.fillStyle = '#ff8a5c';
    ctx.beginPath();
    ctx.ellipse(0, -18, 7.5, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffc2b0';
    ctx.beginPath();
    ctx.ellipse(0, -18, 3.6, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  ear(-9, -17, tilt - 0.2);
  ear(5, -20, tilt + 0.05);

  // Tail
  ctx.fillStyle = '#fff4ea';
  ctx.beginPath();
  ctx.arc(-27, 6, 7, 0, Math.PI * 2);
  ctx.fill();

  // Body + belly
  ctx.fillStyle = '#ff8a5c';
  ctx.beginPath();
  ctx.ellipse(0, 0, 28, 26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffe3cf';
  ctx.beginPath();
  ctx.ellipse(7, 9, 15, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  // Face
  ctx.fillStyle = 'white';
  ctx.beginPath();
  ctx.arc(12, -6, 7.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1f2a37';
  ctx.beginPath();
  if (o.hurt > 0) {
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#1f2a37';
    ctx.moveTo(9, -9);
    ctx.lineTo(16, -3);
    ctx.moveTo(16, -9);
    ctx.lineTo(9, -3);
    ctx.stroke();
  } else {
    ctx.arc(14, -6, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'white';
    ctx.beginPath();
    ctx.arc(15.3, -7.4, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255, 80, 80, 0.35)';
  ctx.beginPath();
  ctx.arc(19, 5, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#c4492a';
  ctx.beginPath();
  ctx.arc(26, -1, 2.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}
