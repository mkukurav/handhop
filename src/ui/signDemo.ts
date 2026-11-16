/**
 * The "what does this sign look like" picture.
 *
 * Static letters: one drawing of the handshape.
 * Motion signs (J, Z, words): a short looping animation. Word signs that
 * happen at the face or chest are shown with a simple figure for reference.
 *
 * Everything is shown as a MIRROR VIEW of a right hand, i.e. what you'd see
 * of your own hand in the camera panel.
 */
import { type HandPose, type HandView, LETTER_POSES, lerpPose, SHAPES } from '../hand/handModel';
import type { SignDef } from '../recognition/signs';
import { h } from './dom';
import { drawHand, handBounds, type P2, projectHand } from './handDrawing';

const W = 300;
const H = 240;

interface Frame {
  pose: HandPose;
  view?: HandView;
  /** Wrist position. */
  x: number;
  y: number;
  scale: number;
}

interface MotionDemo {
  /** Seconds per loop. */
  duration: number;
  /** Draw the head-and-shoulders figure behind the hand. */
  body?: boolean;
  /** Landmark whose path is traced (8 = index tip, 20 = pinky tip). */
  trail?: number;
  frame(u: number): Frame;
}

const smooth = (u: number) => {
  const t = Math.max(0, Math.min(1, u));
  return t * t * (3 - 2 * t);
};
/** 0 before `a`, 1 after `b`, eased in between. */
const ramp = (u: number, a: number, b: number) => smooth((u - a) / (b - a));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Position along a polyline, t in 0..1 spread evenly across the segments. */
function along(points: [number, number][], t: number): P2 {
  const segs = points.length - 1;
  const f = Math.max(0, Math.min(0.9999, t)) * segs;
  const i = Math.floor(f);
  const k = f - i;
  return { x: mix(points[i][0], points[i + 1][0], k), y: mix(points[i][1], points[i + 1][1], k) };
}

const BACK: HandView = { yaw: Math.PI }; // back of the hand toward the viewer

const MOTION_DEMOS: Record<string, MotionDemo> = {
  J: {
    duration: 2.6,
    trail: 20,
    frame: (u) => {
      const down = ramp(u, 0.12, 0.5);
      const hook = ramp(u, 0.5, 0.82);
      // Mostly the wrist moves; a little twist makes the hook curve under and back up.
      return {
        pose: SHAPES.pinky,
        view: { roll: -0.5 * hook },
        x: 176 - 20 * hook,
        y: 168 + 40 * down + 12 * Math.sin(Math.PI * hook) - 14 * hook,
        scale: 62,
      };
    },
  },
  Z: {
    duration: 3,
    trail: 8,
    frame: (u) => {
      const p = along(
        [
          [112, 168],
          [196, 168],
          [112, 222],
          [196, 222],
        ],
        ramp(u, 0.1, 0.85),
      );
      return { pose: SHAPES.point, x: p.x, y: p.y, scale: 54 };
    },
  },
  yes: {
    duration: 2,
    frame: (u) => {
      const nod = Math.max(0, Math.sin(u * Math.PI * 4 - 0.6));
      return { pose: SHAPES.fist, view: { pitch: 0.75 * nod }, x: 150, y: 205 + 5 * nod, scale: 78 };
    },
  },
  no: {
    duration: 2.4,
    frame: (u) => {
      // open → snap shut, twice
      const shut = ramp(u, 0.15, 0.25) - ramp(u, 0.42, 0.52) + ramp(u, 0.58, 0.68) - ramp(u, 0.9, 1);
      return { pose: lerpPose(SHAPES.beakOpen, SHAPES.beakClosed, shut), view: { yaw: 0.95 }, x: 175, y: 205, scale: 74 };
    },
  },
  hello: {
    duration: 2.6,
    body: true,
    frame: (u) => {
      const out = ramp(u, 0.2, 0.6);
      return { pose: SHAPES.flat, view: { roll: mix(-0.4, 0.05, out) }, x: mix(205, 252, out), y: mix(100, 84, out), scale: 29 };
    },
  },
  thank_you: {
    duration: 2.8,
    body: true,
    frame: (u) => {
      const out = ramp(u, 0.2, 0.65);
      return {
        pose: SHAPES.flat,
        view: { yaw: Math.PI, pitch: -0.85 * out },
        x: 150,
        y: mix(170, 204, out),
        scale: mix(30, 40, out),
      };
    },
  },
  please: {
    duration: 2.4,
    body: true,
    frame: (u) => {
      const a = u * Math.PI * 2;
      return { pose: SHAPES.flat, view: { ...BACK, roll: -Math.PI / 2 + 0.25 }, x: 182 + 13 * Math.cos(a), y: 192 + 13 * Math.sin(a), scale: 29 };
    },
  },
  sorry: {
    duration: 2.4,
    body: true,
    frame: (u) => {
      const a = u * Math.PI * 2;
      return { pose: SHAPES.fistThumbUp, view: BACK, x: 150 + 13 * Math.cos(a), y: 212 + 13 * Math.sin(a), scale: 31 };
    },
  },
};

function drawBody(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.fillStyle = '#f6ede2';
  ctx.strokeStyle = '#d8c7b0';
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  // Shoulders / torso
  ctx.beginPath();
  ctx.moveTo(62, H + 10);
  ctx.quadraticCurveTo(64, 142, 122, 128);
  ctx.lineTo(178, 128);
  ctx.quadraticCurveTo(236, 142, 238, H + 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Head
  ctx.beginPath();
  ctx.arc(150, 78, 38, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Face
  ctx.fillStyle = '#b9a58a';
  ctx.beginPath();
  ctx.arc(137, 74, 3, 0, Math.PI * 2);
  ctx.arc(163, 74, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#b9a58a';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(150, 86, 10, 0.2 * Math.PI, 0.8 * Math.PI);
  ctx.stroke();
  ctx.restore();
}

/** Centre a static handshape in the canvas. */
function fitStatic(pose: HandPose): Frame {
  const b = handBounds(pose);
  const pad = 0.28; // room for finger thickness, in palm units
  const bw = b.maxX - b.minX + pad * 2;
  const bh = b.maxY - Math.min(b.minY, 0) + pad * 2 + 0.25; // keep a bit of forearm
  const scale = Math.min(92, (W - 16) / bw, (H - 12) / bh);
  return {
    pose,
    scale,
    x: W / 2 - ((b.minX + b.maxX) / 2) * scale,
    y: H / 2 - ((b.minY + b.maxY) / 2 - 0.12) * scale,
  };
}

export function createSignDemo() {
  const canvas = h('canvas', { class: 'sign-demo', role: 'img' });
  const caption = h('div', { class: 'small muted sign-demo-caption' });
  const el = h('div', { class: 'sign-demo-wrap' }, canvas, caption);
  const ctx = canvas.getContext('2d')!;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = W * dpr;
  canvas.height = H * dpr;

  let sign: SignDef | null = null;
  let active = true;
  let raf = 0;
  let startedAt = 0;

  function paint(u: number) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!sign) return;
    const demo = MOTION_DEMOS[sign.id];
    if (!demo) {
      const pose = LETTER_POSES[sign.id];
      if (!pose) return;
      const f = fitStatic(pose);
      drawHand(ctx, f.pose, f);
      return;
    }
    if (demo.body) drawBody(ctx);
    const f = demo.frame(u);
    if (demo.trail !== undefined) {
      // Trace where the fingertip has been so far in this loop.
      ctx.save();
      ctx.strokeStyle = '#ff7a45';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      const steps = 48;
      for (let i = 0; i <= steps; i++) {
        const fi = demo.frame((u * i) / steps);
        const p = projectHand(fi.pose, fi)[demo.trail];
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.restore();
    }
    drawHand(ctx, f.pose, f);
  }

  function loop(now: number) {
    const demo = sign ? MOTION_DEMOS[sign.id] : undefined;
    if (!demo || !active) return;
    raf = requestAnimationFrame(loop);
    if (!startedAt) startedAt = now;
    paint((((now - startedAt) / 1000) % demo.duration) / demo.duration);
  }

  function restart() {
    cancelAnimationFrame(raf);
    startedAt = 0;
    const demo = sign ? MOTION_DEMOS[sign.id] : undefined;
    if (demo && active) raf = requestAnimationFrame(loop);
    else paint(0);
  }

  return {
    el,
    setSign(next: SignDef | null) {
      sign = next;
      canvas.setAttribute('aria-label', next ? `How to sign ${next.label}: ${next.how}` : '');
      caption.textContent = next ? 'Mirror view · right hand' : '';
      restart();
    },
    /** Pause the animation while hidden. */
    setActive(on: boolean) {
      active = on;
      restart();
    },
    destroy() {
      cancelAnimationFrame(raf);
    },
  };
}
