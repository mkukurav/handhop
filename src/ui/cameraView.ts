/**
 * The live webcam panel with the tracked hand drawn on top.
 * Shows a "Turn on camera" button / loading / error state as needed.
 */
import { settings } from '../app';
import { MOTION_LANDMARK } from '../recognition/motion';
import type { SignDef } from '../recognition/signs';
import type { HandFrame } from '../recognition/types';
import { tracker } from '../vision/handTracker';
import { clear, h } from './dom';

const CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];
const TIPS = new Set([4, 8, 12, 16, 20]);

export interface CameraView {
  el: HTMLElement;
  /** Big green ✓ flash, or red ✕ flash with a shake. */
  flash(kind: 'good' | 'bad'): void;
  destroy(): void;
}

/** How long the movement trail lingers on screen. */
const TRAIL_MS = 1500;

export function createCameraView(
  opts: {
    compact?: boolean;
    /** Landmark index to draw a fading movement trail behind (for motion signs), or null for none. */
    trail?: () => number | null;
  } = {},
): CameraView {
  const canvas = h('canvas', { class: 'camera-overlay' });
  const msg = h('div', { class: 'camera-msg' });
  const hint = h('div', { class: 'camera-hint' }, 'Show your hand to the camera');
  const fps = h('div', { class: 'camera-fps' });
  const flashEl = h('div', { class: 'camera-flash', 'aria-hidden': 'true' });
  const stage = h('div', { class: 'camera-stage' }, tracker.video, canvas, hint, fps, flashEl, msg);
  const el = h('div', { class: `camera${opts.compact ? ' compact' : ''}` }, stage);
  const ctx = canvas.getContext('2d')!;
  let lastHandAt = performance.now();
  let trail: { x: number; y: number; t: number }[] = [];
  let trailLm: number | null = null;

  function drawTrail(frame: HandFrame | null, now: number) {
    const lm = opts.trail?.() ?? null;
    if (lm !== trailLm) {
      trail = [];
      trailLm = lm;
    }
    if (lm === null) return;
    if (frame) trail.push({ x: frame.image[lm].x * canvas.width, y: frame.image[lm].y * canvas.height, t: now });
    while (trail.length && now - trail[0].t > TRAIL_MS) trail.shift();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1];
      const b = trail[i];
      const fresh = 1 - (now - b.t) / TRAIL_MS;
      ctx.strokeStyle = `rgba(255, 196, 0, ${(0.9 * fresh).toFixed(3)})`;
      ctx.lineWidth = Math.max(3, canvas.width / 90) * (0.4 + 0.6 * fresh);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  function renderStatus() {
    clear(msg);
    msg.hidden = tracker.status === 'running';
    stage.classList.toggle('live', tracker.status === 'running');
    if (tracker.status === 'idle') {
      msg.append(
        h('div', { class: 'camera-msg-icon', 'aria-hidden': 'true' }, '📷'),
        h('p', null, 'HandHop watches your hand to check your signs. Video stays on your device.'),
        h('button', { class: 'btn primary', onclick: () => tracker.start() }, 'Turn on camera'),
      );
    } else if (tracker.status === 'starting') {
      msg.append(h('div', { class: 'spinner' }), h('p', null, 'Starting camera and loading the hand model…'));
    } else if (tracker.status === 'error') {
      msg.append(
        h('p', { class: 'error' }, tracker.error),
        h('button', { class: 'btn', onclick: () => tracker.start() }, 'Try again'),
        h('p', { class: 'small' }, 'No camera? Turn on Keyboard mode in Settings to try the game.'),
      );
    }
  }

  function draw(frame: HandFrame | null, now: number) {
    const v = tracker.video;
    if (canvas.width !== v.videoWidth || canvas.height !== v.videoHeight) {
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (frame) lastHandAt = now;
    hint.classList.toggle('show', !frame && now - lastHandAt > 600);
    fps.textContent = settings.showDebug ? `${Math.round(tracker.fps)} fps` : '';
    drawTrail(frame, now);
    if (!frame) return;

    const W = canvas.width;
    const H = canvas.height;
    const pts = frame.image.map((p) => [p.x * W, p.y * H] as const);
    const unit = Math.max(2, W / 160);

    ctx.lineCap = 'round';
    ctx.lineWidth = unit * 1.1;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    for (const [a, b] of CONNECTIONS) {
      ctx.moveTo(pts[a][0], pts[a][1]);
      ctx.lineTo(pts[b][0], pts[b][1]);
    }
    ctx.stroke();

    pts.forEach(([x, y], i) => {
      ctx.beginPath();
      ctx.arc(x, y, TIPS.has(i) ? unit * 1.8 : unit * 1.2, 0, Math.PI * 2);
      ctx.fillStyle = TIPS.has(i) ? '#ff7a45' : '#1aa39a';
      ctx.fill();
    });
  }

  const offStatus = tracker.onStatus(renderStatus);
  const offFrame = tracker.onFrame(draw);
  renderStatus();

  return {
    el,
    flash(kind) {
      flashEl.textContent = kind === 'good' ? '✓' : '✕';
      // Remove + force reflow so the animation restarts even if it's mid-flight.
      flashEl.classList.remove('good', 'bad');
      stage.classList.remove('shake');
      void flashEl.offsetWidth;
      flashEl.classList.add(kind);
      if (kind === 'bad') stage.classList.add('shake');
    },
    destroy() {
      offStatus();
      offFrame();
    },
  };
}

/** The landmark to trail for a motion sign (null for held signs). */
export function motionLandmark(sign: SignDef | null): number | null {
  return sign?.kind === 'motion' ? (MOTION_LANDMARK[sign.id] ?? null) : null;
}

/** A circular progress ring (for "hold the sign"). */
export function createHoldRing(size = 120) {
  const r = size / 2 - 7;
  const c = 2 * Math.PI * r;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('class', 'hold-ring');
  svg.setAttribute('aria-hidden', 'true');
  const track = document.createElementNS(ns, 'circle');
  const bar = document.createElementNS(ns, 'circle');
  for (const el of [track, bar]) {
    el.setAttribute('cx', String(size / 2));
    el.setAttribute('cy', String(size / 2));
    el.setAttribute('r', String(r));
    svg.append(el);
  }
  track.setAttribute('class', 'ring-track');
  bar.setAttribute('class', 'ring-bar');
  bar.setAttribute('stroke-dasharray', String(c));
  bar.setAttribute('transform', `rotate(-90 ${size / 2} ${size / 2})`);

  return {
    el: svg,
    set(progress: number, tone: string) {
      bar.setAttribute('stroke-dashoffset', String(c * (1 - Math.max(0, Math.min(1, progress)))));
      svg.dataset.tone = tone;
    },
  };
}
