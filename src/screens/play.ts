import { getBestScore, saveSettings, setBestScore, settings } from '../app';
import { DIFFICULTIES, type Difficulty, type RunnerResult, RunnerGame } from '../game/runner';
import type { Screen } from '../main';
import { FLIP_EVENT } from '../recognition/easterEgg';
import { DECKS } from '../recognition/signs';
import { tracker } from '../vision/handTracker';
import { createCameraView, motionLandmark } from '../ui/cameraView';
import { append, clear, h } from '../ui/dom';
import { topbar } from '../ui/shell';
import { createSignSession } from '../ui/signSession';
import { music } from '../ui/music';
import { sfx } from '../ui/sound';
import { createTargetCard } from '../ui/targetCard';

/** The runner game: sign the letter on each crate to make Hop jump it. */
/** Decks offered in the game (Look-alikes stays a Practice-only drill). */
const GAME_DECKS = DECKS.filter((d) => d.id !== 'lookalikes');

export const mountPlay: Screen = (root, params) => {
  let deck = GAME_DECKS.find((d) => d.id === params.get('deck')) ?? GAME_DECKS[0];

  const canvas = h('canvas', { class: 'runner', 'aria-label': 'HandHop runner game' });
  const hud = h('div', { class: 'hud' });
  const overlay = h('div', { class: 'overlay' });
  const pauseBtn = h('button', { class: 'icon-btn hud-pause', 'aria-label': 'Pause', onclick: () => togglePause() }, '❚❚');
  const stage = h('section', { class: 'stage' }, canvas, hud, pauseBtn, overlay);
  const card = createTargetCard({ size: 130, allowHow: false });
  const camera = createCameraView({ compact: true, trail: () => motionLandmark(session.target) });

  const game = new RunnerGame(canvas, deck.signs, {
    onTarget: (sign) => {
      card.setTarget(sign, game.state === 'playing' ? 'Next crate coming…' : '');
      session.setTarget(sign);
    },
    onStats: (s) => {
      clear(hud);
      append(hud, [
        h('span', { class: 'hearts', 'aria-label': `${s.lives} lives` }, '♥'.repeat(s.lives) + '♡'.repeat(Math.max(0, 3 - s.lives))),
        h('span', null, h('strong', null, String(s.score)), ' pts'),
        s.streak >= 2 ? h('span', { class: 'streak' }, `🔥 ${s.streak}`) : null,
      ]);
    },
    onMiss: () => camera.flash('bad'),
    onGameOver: (r) => showGameOver(r),
  });
  game.setDifficulty(settings.difficulty);

  let lastStatus = '';
  const session = createSignSession({
    holdMs: 300, // shorter than Practice so the game feels responsive
    active: () => game.state === 'playing',
    onState: (state, result) => {
      card.setState(state, result);
      if (state.status === 'wrong' && lastStatus !== 'wrong') {
        camera.flash('bad');
        sfx.wrong();
      }
      lastStatus = state.status;
    },
    onMatch: () => {
      if (game.signCorrect()) camera.flash('good');
    },
  });

  function canStart() {
    return tracker.status === 'running' || settings.keyboardMode;
  }

  function showStart() {
    clear(overlay);
    overlay.hidden = false;
    const deckSelect = h(
      'div',
      { class: 'chips center' },
      ...GAME_DECKS.map((d) =>
        h(
          'button',
          {
            class: `chip${d.id === deck.id ? ' active' : ''}`,
            onclick: () => {
              deck = d;
              game.setDeck(d.signs);
              showStart();
            },
          },
          d.name,
        ),
      ),
    );
    const difficultySelect = h(
      'div',
      { class: 'chips center' },
      ...(Object.keys(DIFFICULTIES) as Difficulty[]).map((d) =>
        h(
          'button',
          {
            class: `chip${d === settings.difficulty ? ' active' : ''}`,
            title: DIFFICULTIES[d].blurb,
            onclick: () => {
              saveSettings({ difficulty: d });
              game.setDifficulty(d);
              showStart();
            },
          },
          DIFFICULTIES[d].label,
        ),
      ),
    );
    const startBtn = canStart()
      ? h('button', { class: 'btn primary big', onclick: () => begin() }, 'Start')
      : h(
          'button',
          { class: 'btn primary big', onclick: () => tracker.start(), disabled: tracker.status === 'starting' },
          tracker.status === 'starting' ? 'Starting camera…' : 'Turn on camera to start',
        );
    overlay.append(
      h(
        'div',
        { class: 'overlay-card' },
        h('h2', null, 'Ready to hop?'),
        h('p', { class: 'small' }, 'Sign the letter on each crate before it reaches Hop. Three bumps and the run is over.'),
        h('div', { class: 'option-row' }, h('span', { class: 'option-label' }, 'Signs'), deckSelect),
        h('div', { class: 'option-row' }, h('span', { class: 'option-label' }, 'Speed'), difficultySelect),
        h(
          'p',
          { class: 'small muted' },
          `${DIFFICULTIES[settings.difficulty].label}: ${DIFFICULTIES[settings.difficulty].blurb}, getting faster as you go. Best score: ${getBestScore()}`,
        ),
        startBtn,
        tracker.status === 'error' ? h('p', { class: 'small error' }, tracker.error) : null,
        settings.keyboardMode ? h('p', { class: 'small muted' }, 'Keyboard mode: press the letter (or Enter) to sign.') : null,
      ),
    );
  }

  function begin() {
    overlay.hidden = true;
    game.start();
    music.rewind();
    music.start(settings.difficulty);
    canvas.focus();
  }

  function togglePause() {
    if (game.state === 'playing') {
      game.pause();
      music.stop();
      clear(overlay);
      overlay.hidden = false;
      overlay.append(
        h(
          'div',
          { class: 'overlay-card' },
          h('h2', null, 'Paused'),
          h('button', { class: 'btn primary big', onclick: () => togglePause() }, 'Resume'),
          h('p', { class: 'small muted' }, 'Space or Esc to pause/resume'),
        ),
      );
    } else if (game.state === 'paused') {
      overlay.hidden = true;
      game.resume();
      music.start(settings.difficulty);
    }
  }

  function showGameOver(r: RunnerResult) {
    music.stop();
    const best = getBestScore();
    const newBest = r.score > best;
    if (newBest) setBestScore(r.score);
    const missedIds = [...new Set(r.missed.map((s) => s.id))];
    setTimeout(() => {
      clear(overlay);
      overlay.hidden = false;
      overlay.append(
        h(
          'div',
          { class: 'overlay-card' },
          h('h2', null, newBest ? 'New best score!' : 'Run over'),
          h(
            'div',
            { class: 'big-stats' },
            h('div', null, h('strong', null, String(r.score)), h('span', null, 'points')),
            h('div', null, h('strong', null, String(r.cleared)), h('span', null, 'signs')),
            h('div', null, h('strong', null, String(r.bestStreak)), h('span', null, 'best streak')),
          ),
          missedIds.length
            ? h(
                'div',
                null,
                h('p', { class: 'small muted' }, 'Signs that got past you:'),
                h('div', { class: 'chips center' }, ...missedIds.map((id) => h('span', { class: 'chip static' }, r.missed.find((s) => s.id === id)!.label))),
              )
            : null,
          h(
            'div',
            { class: 'row center' },
            h('button', { class: 'btn primary big', onclick: () => begin() }, 'Play again'),
            missedIds.length
              ? h('a', { class: 'btn big', href: `#/practice?signs=${missedIds.join(',')}` }, 'Practice these')
              : null,
          ),
        ),
      );
    }, 700);
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Escape') {
      if (game.state === 'playing' || game.state === 'paused') {
        e.preventDefault();
        togglePause();
      }
    }
  };
  const onFlip = () => game.flip();
  const onVisibility = () => {
    if (document.hidden && game.state === 'playing') togglePause();
  };
  const onTracker = () => {
    game.setDifficulty(settings.difficulty); // may have been changed in Settings
    if (game.state === 'ready') showStart();
  };

  root.append(
    topbar('play'),
    h(
      'main',
      { class: 'play' },
      h('div', { class: 'play-grid' }, stage, h('aside', { class: 'side' }, h('div', { class: 'card' }, card.el), h('div', { class: 'card' }, camera.el))),
    ),
  );

  window.addEventListener('keydown', onKey);
  window.addEventListener(FLIP_EVENT, onFlip);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('handhop:settings', onTracker);
  const offStatus = tracker.onStatus(onTracker);
  card.setTarget(null, 'Press Start to play');
  game.state = 'ready';
  hud.append(h('span', { class: 'hearts' }, '♥♥♥'), h('span', null, h('strong', null, '0'), ' pts'));
  showStart();

  return () => {
    music.stop();
    game.destroy();
    session.destroy();
    card.destroy();
    camera.destroy();
    offStatus();
    window.removeEventListener('keydown', onKey);
    window.removeEventListener(FLIP_EVENT, onFlip);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('handhop:settings', onTracker);
  };
};
