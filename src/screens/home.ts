import { drawHop } from '../game/runner';
import { FLIP_EVENT, FLIP_S, flipAngle } from '../recognition/easterEgg';
import type { Screen } from '../main';
import { createCameraView } from '../ui/cameraView';
import { h } from '../ui/dom';
import { topbar } from '../ui/shell';

export const mountHome: Screen = (root) => {
  const mascot = h('canvas', { class: 'mascot', width: 480, height: 480, 'aria-hidden': 'true' });
  const camera = createCameraView({ compact: true });

  root.append(
    topbar('home'),
    h(
      'main',
      { class: 'home' },
      h(
        'section',
        { class: 'hero' },
        mascot,
        h(
          'div',
          null,
          h('h1', null, 'HandHop'),
          h(
            'p',
            { class: 'lead' },
            'Learn the ASL alphabet and your first signs. Your webcam checks each sign, and getting it right makes Hop jump.',
          ),
          h(
            'div',
            { class: 'cta-row' },
            h('a', { class: 'btn primary big', href: '#/play' }, 'Play'),
            h('a', { class: 'btn big', href: '#/practice' }, 'Practice'),
            h('a', { class: 'btn ghost big', href: '#/train' }, 'Train the model'),
          ),
        ),
      ),
      h(
        'section',
        { class: 'home-grid' },
        h('div', { class: 'card' }, h('h2', null, 'Camera check'), camera.el),
        h(
          'div',
          { class: 'card' },
          h('h2', null, 'How it works'),
          h(
            'ol',
            { class: 'steps' },
            h('li', null, h('strong', null, 'Turn on your camera. '), 'HandHop tracks 21 points on your hand, right in your browser.'),
            h('li', null, h('strong', null, 'Practice. '), 'See a letter or sign, make it, and get a right/wrong answer.'),
            h('li', null, h('strong', null, 'Play. '), 'Crates roll toward Hop. Sign the letter on each crate to jump it.'),
            h('li', null, h('strong', null, 'Train. '), 'Record your own examples so recognition works better for your hands.'),
          ),
          h('p', { class: 'small muted' }, 'Tip: sit about an arm’s length from the camera with your signing hand in good light.'),
        ),
      ),
    ),
  );

  // Little idle animation for the mascot.
  const ctx = mascot.getContext('2d')!;
  let raf = 0;
  const start = performance.now();
  let flipAt: number | null = null;
  const onFlip = () => {
    flipAt ??= performance.now();
  };
  window.addEventListener(FLIP_EVENT, onFlip);
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    const t = (now - start) / 1000;
    if (flipAt !== null) {
      const u = (now - flipAt) / 1000 / FLIP_S;
      if (u < 1) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, mascot.width, mascot.height);
        ctx.setTransform(3, 0, 0, 3, 0, 0);
        const lift = -Math.sin(u * Math.PI) * 70;
        drawHop(ctx, 80, 148, { lift, vy: u < 0.5 ? -400 : 400, squash: 0, hurt: 0, phase: 0, t, running: false, spin: flipAngle(u) });
        return;
      }
      flipAt = null;
    }
    const cycle = t % 1.6;
    const lift = cycle < 0.7 ? -Math.sin((cycle / 0.7) * Math.PI) * 40 : 0;
    const squash = cycle >= 0.7 && cycle < 0.9 ? 1 - (cycle - 0.7) / 0.2 : 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, mascot.width, mascot.height);
    // Canvas buffer is 480×480 shown at 240×240 CSS px; draw in a 160×160 space.
    ctx.setTransform(3, 0, 0, 3, 0, 0);
    drawHop(ctx, 80, 148, { lift, vy: cycle < 0.35 ? -400 : 400, squash, hurt: 0, phase: 0, t, running: false });
  };
  raf = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener(FLIP_EVENT, onFlip);
    camera.destroy();
  };
};
