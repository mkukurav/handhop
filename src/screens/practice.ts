import { settings } from '../app';
import type { Screen } from '../main';
import { DECKS, type Deck, getDeck, getSign, type SignDef } from '../recognition/signs';
import { createCameraView } from '../ui/cameraView';
import { clear, h, shuffle } from '../ui/dom';
import { topbar } from '../ui/shell';
import { createSignSession } from '../ui/signSession';
import { sfx } from '../ui/sound';
import { createTargetCard } from '../ui/targetCard';

/** Practice: show one sign at a time, tell the learner when they got it. */
export const mountPractice: Screen = (root, params) => {
  const customIds = params.get('signs');
  const customDeck: Deck | null = customIds
    ? { id: 'custom', name: 'Missed signs', signs: customIds.split(',').map(getSign) }
    : null;
  let deck: Deck = customDeck ?? getDeck(params.get('deck') ?? 'alphabet');

  let queue: SignDef[] = [];
  let advanceTimer = 0;
  const stats = { correct: 0, skipped: 0, streak: 0 };

  const card = createTargetCard({ showHow: true });
  const camera = createCameraView();
  const statsEl = h('div', { class: 'stats-row' });
  const progressEl = h('div', { class: 'small muted' });
  const keyboardHint = h('p', { class: 'small muted keyboard-hint' });
  const deckRow = h('div', { class: 'chips', role: 'tablist' });

  const session = createSignSession({
    holdMs: 600,
    onState: (state, result) => card.setState(state, result),
    onMatch: () => {
      stats.correct++;
      stats.streak++;
      sfx.correct();
      card.showCorrect();
      renderStats();
      session.setTarget(null);
      advanceTimer = window.setTimeout(next, 900);
    },
  });

  function renderStats() {
    clear(statsEl);
    statsEl.append(
      h('span', null, h('strong', null, String(stats.correct)), ' correct'),
      h('span', null, h('strong', null, String(stats.streak)), ' in a row'),
      h('span', null, h('strong', null, String(stats.skipped)), ' skipped'),
    );
  }

  function renderDecks() {
    clear(deckRow);
    const decks = customDeck ? [customDeck, ...DECKS] : DECKS;
    for (const d of decks) {
      deckRow.append(
        h(
          'button',
          {
            class: `chip${d.id === deck.id ? ' active' : ''}`,
            role: 'tab',
            'aria-selected': String(d.id === deck.id),
            onclick: () => {
              deck = d;
              queue = [];
              renderDecks();
              next();
            },
          },
          d.name,
        ),
      );
    }
  }

  function next() {
    clearTimeout(advanceTimer);
    if (queue.length === 0) queue = shuffle(deck.signs);
    const sign = queue.shift()!;
    card.setTarget(sign);
    session.setTarget(sign);
    progressEl.textContent = `${deck.signs.length - queue.length} of ${deck.signs.length} in “${deck.name}”`;
  }

  function renderKeyboardHint() {
    keyboardHint.textContent = settings.keyboardMode
      ? 'Keyboard mode is on: press the letter (or Enter) to count it as signed.'
      : '';
  }

  root.append(
    topbar('practice'),
    h(
      'main',
      { class: 'practice' },
      h('div', { class: 'page-head' }, h('h1', null, 'Practice'), deckRow),
      h(
        'div',
        { class: 'practice-grid' },
        h(
          'section',
          { class: 'card target-col' },
          card.el,
          h(
            'div',
            { class: 'row' },
            h(
              'button',
              {
                class: 'btn',
                onclick: () => {
                  stats.skipped++;
                  stats.streak = 0;
                  renderStats();
                  next();
                },
              },
              'Skip',
            ),
          ),
          progressEl,
        ),
        h('section', { class: 'card camera-col' }, camera.el, statsEl, keyboardHint),
      ),
    ),
  );

  const onSettings = () => renderKeyboardHint();
  window.addEventListener('handhop:settings', onSettings);
  renderDecks();
  renderStats();
  renderKeyboardHint();
  next();

  return () => {
    clearTimeout(advanceTimer);
    session.destroy();
    camera.destroy();
    window.removeEventListener('handhop:settings', onSettings);
  };
};
