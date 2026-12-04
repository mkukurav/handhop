/** Page chrome: top bar with navigation + the Settings dialog. */
import { knn, recognizer, saveSettings, settings } from '../app';
import { music, TRACK_IDS, TRACKS } from './music';
import { AUTO_KNN_MIN_LABELS } from '../recognition/recognizer';
import type { RecognizerMode } from '../recognition/recognizer';
import { h } from './dom';

const NAV = [
  { href: '#/practice', label: 'Practice', id: 'practice' },
  { href: '#/play', label: 'Play', id: 'play' },
  { href: '#/train', label: 'Train', id: 'train' },
];

export function topbar(active: string): HTMLElement {
  return h(
    'header',
    { class: 'topbar' },
    h('a', { class: 'brand', href: '#/' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, '🐰'), 'HandHop'),
    h(
      'nav',
      null,
      ...NAV.map((n) => h('a', { href: n.href, class: n.id === active ? 'active' : '' }, n.label)),
      h('button', { class: 'icon-btn', title: 'Settings', 'aria-label': 'Settings', onclick: openSettings }, '⚙︎'),
    ),
  );
}

export function openSettings() {
  const counts = knn.counts();
  const trained = Object.keys(counts).length;

  const select = h(
    'select',
    {
      onchange: (e: Event) => {
        saveSettings({ recognizer: (e.target as HTMLSelectElement).value as RecognizerMode });
        sourceNote.textContent = sourceText();
      },
    },
    h('option', { value: 'auto' }, 'Auto'),
    h('option', { value: 'rules' }, 'Rules (no training needed)'),
    h('option', { value: 'knn' }, 'Trained model (k-NN)'),
  );
  select.value = settings.recognizer;
  const sourceText = () =>
    `Using: ${recognizer.activeSource() === 'knn' ? 'trained model' : 'rules'}. ` +
    `Trained letters: ${trained}. Auto switches to the trained model at ${AUTO_KNN_MIN_LABELS}+ letters.`;
  const sourceNote = h('p', { class: 'small muted' }, sourceText());

  const toggle = (key: 'keyboardMode' | 'showDebug' | 'sound', label: string, help: string) =>
    h(
      'label',
      { class: 'toggle' },
      h('input', {
        type: 'checkbox',
        checked: settings[key],
        onchange: (e: Event) => saveSettings({ [key]: (e.target as HTMLInputElement).checked }),
      }),
      h('span', null, h('strong', null, label), h('span', { class: 'small muted' }, help)),
    );

  const difficulty = h(
    'select',
    { onchange: (e: Event) => saveSettings({ difficulty: (e.target as HTMLSelectElement).value as typeof settings.difficulty }) },
    h('option', { value: 'easy' }, 'Easy (about 7 seconds per sign)'),
    h('option', { value: 'normal' }, 'Normal (about 5 seconds per sign)'),
    h('option', { value: 'hard' }, 'Hard (about 3 seconds per sign)'),
  );
  difficulty.value = settings.difficulty;
  const musicNote = h('span', { class: 'small muted' });
  const previewBtn = h('button', { type: 'button', class: 'btn small' });
  const syncMusic = () => {
    const id = settings.music;
    musicNote.textContent = id === 'off' ? 'No music while you play.' : TRACKS[id].description;
    previewBtn.disabled = id === 'off';
    previewBtn.textContent = music.previewing ? '■ Stop' : '▶ Preview';
  };
  const musicSelect = h(
    'select',
    {
      onchange: (e: Event) => {
        const id = (e.target as HTMLSelectElement).value as typeof settings.music;
        saveSettings({ music: id });
        if (id === 'off') music.stopPreview();
        else if (music.previewing) music.preview(id);
        syncMusic();
      },
    },
    ...TRACK_IDS.map((id) => h('option', { value: id }, TRACKS[id].name)),
    h('option', { value: 'off' }, 'Off'),
  );
  musicSelect.value = settings.music;
  previewBtn.addEventListener('click', () => {
    if (music.previewing) music.stopPreview();
    else if (settings.music !== 'off') music.preview(settings.music);
    syncMusic();
  });
  syncMusic();
  const musicField = h(
    'div',
    { class: 'field' },
    h('strong', null, 'Game music'),
    h('div', { class: 'row' }, musicSelect, previewBtn),
    musicNote,
  );
  const thresholdOut = h('output', null, settings.threshold.toFixed(2));
  const dialog = h(
    'dialog',
    { class: 'settings' },
    h(
      'form',
      { method: 'dialog' },
      h('h2', null, 'Settings'),
      h('label', { class: 'field' }, h('strong', null, 'Letter recogniser'), select),
      sourceNote,
      h(
        'label',
        { class: 'field' },
        h('strong', null, 'Strictness ', thresholdOut),
        h('input', {
          type: 'range',
          min: '0.35',
          max: '0.85',
          step: '0.05',
          value: String(settings.threshold),
          oninput: (e: Event) => {
            const v = Number((e.target as HTMLInputElement).value);
            thresholdOut.textContent = v.toFixed(2);
            saveSettings({ threshold: v });
          },
        }),
        h('span', { class: 'small muted' }, 'Higher = the sign must match more closely to count.'),
      ),
      h('label', { class: 'field' }, h('strong', null, 'Game difficulty'), difficulty, h('span', { class: 'small muted' }, 'Harder = the level moves faster.')),
      toggle('keyboardMode', 'Keyboard mode', 'Press the letter key (or Enter) to fake a correct sign. For testing without a camera.'),
      toggle('showDebug', 'Show recognition details', 'Shows what the recogniser sees and its scores.'),
      toggle('sound', 'Sound effects', ''),
      musicField,
      h('div', { class: 'dialog-actions' }, h('button', { class: 'btn primary', value: 'close' }, 'Done')),
    ),
  );
  dialog.addEventListener('close', () => {
    music.stopPreview();
    dialog.remove();
    window.dispatchEvent(new Event('handhop:settings'));
  });
  document.body.append(dialog);
  dialog.showModal();
}
