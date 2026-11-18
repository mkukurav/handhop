/**
 * The "sign this" card: big letter/word, hold ring, status line, how-to text.
 */
import { settings } from '../app';
import type { MatchState } from '../recognition/matcher';
import type { RecognitionResult } from '../recognition/recognizer';
import type { SignDef } from '../recognition/signs';
import { createHoldRing } from './cameraView';
import { h } from './dom';
import { createSignDemo } from './signDemo';

const STATUS_TEXT: Record<string, (s: SignDef) => string> = {
  idle: () => '',
  'no-hand': () => 'Show your hand to the camera',
  trying: (s) => (s.kind === 'motion' ? 'Make the starting handshape, then move' : 'Make the sign and hold it'),
  ready: () => 'Good handshape, now do the movement',
  holding: () => 'Hold it…',
  wrong: () => 'Not quite. Try again',
  matched: () => 'Correct!',
};

export function createTargetCard(opts: { showHow?: boolean; size?: number; /** false hides the "Show me how" button entirely (the game). */ allowHow?: boolean } = {}) {
  const allowHow = opts.allowHow ?? true;
  const ring = createHoldRing(opts.size ?? 160);
  const glyph = h('div', { class: 'target-glyph' });
  const badge = h('span', { class: 'badge' });
  const status = h('div', { class: 'target-status', 'aria-live': 'polite' });
  const how = h('p', { class: 'target-how' });
  const demo = createSignDemo();
  // Picture (or animation) of the sign + the written description.
  const howBox = h('div', { class: 'target-howbox' }, demo.el, how);
  const setHowVisible = (visible: boolean) => {
    howBox.hidden = !visible || !allowHow;
    howToggle.textContent = visible ? 'Hide how' : 'Show me how';
    demo.setActive(visible && allowHow);
  };
  const howToggle = h('button', { class: 'link', onclick: () => setHowVisible(!!howBox.hidden) }, 'Show me how');
  const debug = h('div', { class: 'debug-line' });
  const el = h(
    'div',
    { class: 'target-card' },
    h('div', { class: 'target-label' }, 'Sign this', badge),
    h('div', { class: 'target-ring' }, ring.el, glyph),
    status,
    howToggle,
    howBox,
    debug,
  );
  howToggle.hidden = !allowHow;
  setHowVisible(!!opts.showHow);

  let current: SignDef | null = null;

  return {
    el,
    /** `idleText` is shown when there's no target (e.g. "Press Start"). */
    setTarget(sign: SignDef | null, idleText = '') {
      current = sign;
      el.classList.remove('correct', 'wrong');
      glyph.textContent = sign ? sign.label : '';
      howToggle.hidden = !sign || !allowHow;
      glyph.classList.toggle('word', !!sign && sign.category === 'word');
      badge.textContent = sign ? (sign.kind === 'motion' ? 'move' : 'hold') : '';
      badge.className = `badge ${sign?.kind ?? ''}`;
      how.textContent = sign?.how ?? '';
      demo.setSign(sign);
      status.textContent = sign ? STATUS_TEXT.trying(sign) : idleText;
      ring.set(0, 'neutral');
    },
    setState(state: MatchState, result?: RecognitionResult) {
      if (!current) return;
      status.textContent = STATUS_TEXT[state.status]?.(current) ?? '';
      const tone =
        state.status === 'matched' || state.status === 'holding'
          ? 'good'
          : state.status === 'ready'
            ? 'ready'
            : state.status === 'wrong'
              ? 'wrong'
              : 'neutral';
      ring.set(state.progress, tone);
      el.classList.toggle('correct', state.status === 'matched');
      el.classList.toggle('wrong', state.status === 'wrong');

      if (settings.showDebug && result) {
        const top = result.best
          .slice(0, 3)
          .map((p) => `${p.label} ${(p.score * 100).toFixed(0)}%`)
          .join(' · ');
        debug.textContent = `${result.source}: ${top || '—'}${result.motion.length ? `  motion: ${result.motion.join(',')}` : ''}`;
      } else {
        debug.textContent = '';
      }
    },
    destroy() {
      demo.destroy();
    },
    showCorrect() {
      el.classList.add('correct');
      status.textContent = 'Correct!';
      ring.set(1, 'good');
    },
  };
}
