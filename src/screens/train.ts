/**
 * Train: record examples of each static letter for the k-NN model, and
 * watch what both recognisers see in real time. This is the "lab" screen
 * for tuning recognition.
 *
 * J and Z are motion signs, so the k-NN (which learns still handshapes)
 * can't use recordings of them. Selecting J or Z switches the panel to a
 * live tester: it shows the fingertip trail and counts each detected J/Z.
 */
import { knn, recognizer, settings } from '../app';
import type { HandFeatures } from '../recognition/features';
import { knnFeatures, type Sample } from '../recognition/knn';
import { AUTO_KNN_MIN_LABELS } from '../recognition/recognizer';
import { MOTION_START_SHAPE, shapeMemberships } from '../recognition/motion';
import { getSign, LETTERS, STATIC_LETTER_IDS } from '../recognition/signs';
import type { HandFrame, Prediction } from '../recognition/types';
import type { Screen } from '../main';
import { tracker } from '../vision/handTracker';
import { createCameraView, motionLandmark } from '../ui/cameraView';
import { clear, h } from '../ui/dom';
import { topbar } from '../ui/shell';
import { sfx } from '../ui/sound';

const FRAMES_PER_RECORDING = 30;
const COUNTDOWN_S = 3;

export const mountTrain: Screen = (root) => {
  let selected = 'A';
  let recording: { label: string; frames: Sample[] } | null = null;
  let countdownTimer = 0;
  let autoAdvance = true;
  let lastReadout = 0;
  /** Keep the "Got it!" message up until this time before coaching again. */
  let celebrateUntil = 0;
  const motionLog: string[] = [];
  /** How many times each motion letter was detected on this visit. */
  const motionHits: Record<string, number> = {};
  const isMotion = () => getSign(selected).kind === 'motion';

  const camera = createCameraView({ trail: () => motionLandmark(getSign(selected)) });
  const letterGrid = h('div', { class: 'letter-grid' });
  const howEl = h('p', { class: 'small muted' });
  const recordBtn = h('button', { class: 'btn primary big', onclick: () => startRecording() });
  const recordStatus = h('div', { class: 'record-status', 'aria-live': 'polite' });
  const motionStatus = h('div', { class: 'record-status motion-status', 'aria-live': 'polite' });
  const modelInfo = h('p', { class: 'small muted' });
  const rulesBars = h('div', { class: 'bars' });
  const knnBars = h('div', { class: 'bars' });
  const motionEl = h('div', { class: 'small motion-log' });
  const featureTable = h('table', { class: 'features' });
  const clearOneBtn = h('button', {
    class: 'btn small',
    onclick: () => {
      if (confirm(`Delete all samples of “${selected}”?`)) {
        knn.clear(selected);
        renderLetters();
      }
    },
  });
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: onImport });

  function renderLetters() {
    const counts = knn.counts();
    clear(letterGrid);
    for (const { id, kind } of LETTERS) {
      const motion = kind === 'motion';
      const n = motion ? (motionHits[id] ?? 0) : (counts[id] ?? 0);
      letterGrid.append(
        h(
          'button',
          {
            class: `letter-btn${motion ? ' motion' : ''}${id === selected ? ' active' : ''}${n > 0 ? ' has' : ''}`,
            title: motion ? `${id} is a movement. Select it to test it live.` : undefined,
            onclick: () => {
              if (recording) return;
              selected = id;
              recognizer.resetMotion();
              renderLetters();
            },
          },
          h('span', null, id),
          h('small', null, motion ? `✓${n}` : String(n)),
        ),
      );
    }
    const motion = isMotion();
    howEl.textContent = getSign(selected).how;
    clearOneBtn.textContent = `Clear “${selected}”`;
    clearOneBtn.disabled = !counts[selected];
    clearOneBtn.hidden = motion;
    recordBtn.hidden = motion;
    recordStatus.hidden = motion;
    motionStatus.hidden = !motion;
    if (motion && tracker.status !== 'running') motionStatus.textContent = 'Turn on the camera to test it.';
    recordBtn.textContent = recording ? 'Recording…' : `Record “${selected}”`;
    recordBtn.disabled = !!recording || tracker.status !== 'running';
    const labels = Object.keys(counts).length;
    modelInfo.textContent =
      `${knn.samples.length} samples across ${labels} letters. ` +
      (settings.recognizer === 'auto'
        ? labels >= AUTO_KNN_MIN_LABELS
          ? 'Auto mode is using the trained model.'
          : `Auto mode switches to the trained model at ${AUTO_KNN_MIN_LABELS} letters.`
        : `Recogniser set to “${settings.recognizer}” in Settings.`);
  }

  function startRecording() {
    if (recording || isMotion() || tracker.status !== 'running') return;
    let n = COUNTDOWN_S;
    recordBtn.disabled = true;
    const tick = () => {
      if (n > 0) {
        recordStatus.textContent = `Get ready to sign “${selected}”… ${n}`;
        n--;
        countdownTimer = window.setTimeout(tick, 1000);
      } else {
        recording = { label: selected, frames: [] };
        recordStatus.textContent = `Recording “${selected}”. Move your hand around a little.`;
        renderLetters();
      }
    };
    tick();
  }

  function finishRecording() {
    if (!recording) return;
    const { label, frames } = recording;
    recording = null;
    knn.addMany(frames);
    recordStatus.textContent = `Saved ${frames.length} samples of “${label}”.`;
    if (autoAdvance) {
      // Next still letter (J and Z have nothing to record).
      const i = STATIC_LETTER_IDS.indexOf(label);
      selected = STATIC_LETTER_IDS[(i + 1) % STATIC_LETTER_IDS.length];
    }
    renderLetters();
  }

  function onFrame(frame: HandFrame | null, now: number) {
    // While testing J or Z, only run that detector so other signs can't interrupt it.
    const testing = isMotion() ? selected : null;
    const r = recognizer.process(frame, now, testing ? [testing] : undefined);
    if (r.motion.length) {
      motionLog.unshift(`${new Date().toLocaleTimeString()}  ${r.motion.map((id) => getSign(id).label).join(', ')}`);
      motionLog.length = Math.min(motionLog.length, 5);
    }
    if (testing) {
      if (r.motion.includes(testing)) {
        motionHits[testing] = (motionHits[testing] ?? 0) + 1;
        camera.flash('good');
        sfx.correct();
        motionStatus.textContent = `Got it! ${testing} detected (${motionHits[testing]}×). Do it again?`;
        motionStatus.dataset.tone = 'good';
        celebrateUntil = now + 1500;
        renderLetters();
      } else if (now - lastReadout >= 100 && now >= celebrateUntil) {
        const shape = MOTION_START_SHAPE[testing];
        const ready = !!r.features && shapeMemberships(r.features)[shape] > 0.5;
        const start = testing === 'J' ? 'I (pinky up)' : '1 (index up)';
        motionStatus.textContent = !r.hand
          ? 'Show your hand to the camera.'
          : ready
            ? `Good ${start} shape. Now draw the ${testing}. The yellow line shows your fingertip.`
            : `Make the ${start} handshape.`;
        motionStatus.dataset.tone = ready ? 'ready' : '';
      }
    }
    if (recording && frame && r.features) {
      recording.frames.push({ label: recording.label, f: knnFeatures(frame, r.features) });
      recordStatus.textContent = `Recording “${recording.label}”… ${recording.frames.length}/${FRAMES_PER_RECORDING}`;
      if (recording.frames.length >= FRAMES_PER_RECORDING) finishRecording();
    }
    // The DOM readout doesn't need 30 updates a second.
    if (now - lastReadout < 100) return;
    lastReadout = now;
    renderBars(rulesBars, r.rules, r.source === 'rules');
    renderBars(knnBars, r.knn, r.source === 'knn', knn.samples.length ? '' : 'Record some letters to train it.');
    clear(motionEl);
    motionEl.append(...(motionLog.length ? motionLog.map((l) => h('div', null, l)) : [h('div', { class: 'muted' }, 'Try J, Z, yes, no, hello…')]));
    renderFeatures(r.features);
  }

  function renderBars(el: HTMLElement, preds: Prediction[], inUse: boolean, empty = '') {
    clear(el);
    el.classList.toggle('in-use', inUse);
    if (!preds.length) {
      el.append(h('div', { class: 'small muted' }, empty || 'No hand'));
      return;
    }
    for (const p of preds.slice(0, 5)) {
      el.append(
        h(
          'div',
          { class: 'bar-row' },
          h('span', { class: 'bar-label' }, p.label),
          h('span', { class: 'bar' }, h('span', { class: 'bar-fill', style: { width: `${Math.round(p.score * 100)}%` } })),
          h('span', { class: 'bar-val' }, `${Math.round(p.score * 100)}`),
        ),
      );
    }
  }

  function renderFeatures(f: HandFeatures | null) {
    clear(featureTable);
    if (!f) return;
    const fingers = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
    const pct = (x: number) => `${Math.round(x * 100)}`;
    featureTable.append(
      h('tr', null, h('th', null, ''), ...fingers.map((n) => h('th', null, n))),
      h('tr', null, h('td', null, 'straight'), ...fingers.map((n) => h('td', null, pct(f.straight[n])))),
      h('tr', null, h('td', null, 'curled'), ...fingers.map((n) => h('td', null, pct(f.curled[n])))),
      h('tr', null, h('td', null, 'bend (rad)'), ...fingers.map((n) => h('td', null, f.flex[n].toFixed(2)))),
    );
    const rows: [string, number][] = [
      ['thumbAcross', f.thumbAcross],
      ['thumbOut', f.thumbOut],
      ['thumbHeight', f.thumbHeight],
      ['tipsHeight', f.tipsHeight],
      ['thumbDepth', f.thumbDepth],
      ['spreadIM', f.spreadIM],
      ['crossIM', f.crossIM],
      ['thumb→index tip', f.thumbTo.indexTip],
      ['thumb→middle tip', f.thumbTo.middleTip],
      ['index dir (x, y)', NaN],
    ];
    for (const [name, val] of rows) {
      featureTable.append(
        h(
          'tr',
          null,
          h('td', null, name),
          h('td', { colspan: 5 }, Number.isNaN(val) ? `${f.dir.index.x.toFixed(2)}, ${f.dir.index.y.toFixed(2)}` : val.toFixed(2)),
        ),
      );
    }
  }

  function onExport() {
    const blob = new Blob([JSON.stringify(knn.toFile())], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `handhop-samples-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function onImport() {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const n = knn.importFile(JSON.parse(await file.text()));
      recordStatus.textContent = `Imported ${n} samples.`;
    } catch (err) {
      recordStatus.textContent = `Import failed: ${(err as Error).message}`;
    }
    fileInput.value = '';
    renderLetters();
  }

  root.append(
    topbar('train'),
    h(
      'main',
      { class: 'train' },
      h(
        'div',
        { class: 'page-head' },
        h('h1', null, 'Train'),
        h(
          'p',
          { class: 'muted' },
          'Record examples of each letter to teach HandHop your signing. More people = better recognition for everyone. Recordings are hand-point coordinates only (no video) and stay in this browser unless you export them. J and Z are movements, so select them to test them live instead.',
        ),
      ),
      h(
        'div',
        { class: 'train-grid' },
        h(
          'section',
          { class: 'card' },
          h('h2', null, 'Letters'),
          letterGrid,
          howEl,
          h(
            'label',
            { class: 'toggle small' },
            h('input', { type: 'checkbox', checked: autoAdvance, onchange: (e: Event) => (autoAdvance = (e.target as HTMLInputElement).checked) }),
            h('span', null, 'Move to the next letter after recording'),
          ),
          modelInfo,
          h(
            'div',
            { class: 'row wrap' },
            h('button', { class: 'btn small', onclick: onExport }, 'Export'),
            h('button', { class: 'btn small', onclick: () => fileInput.click() }, 'Import'),
            clearOneBtn,
            h(
              'button',
              {
                class: 'btn small danger',
                onclick: () => {
                  if (confirm('Delete ALL recorded samples? Export first if you want to keep them.')) {
                    knn.clear();
                    renderLetters();
                  }
                },
              },
              'Clear all',
            ),
            fileInput,
          ),
        ),
        h('section', { class: 'card' }, camera.el, h('div', { class: 'record-row' }, recordBtn, recordStatus, motionStatus)),
        h(
          'section',
          { class: 'card readout' },
          h('h3', null, 'Rules'),
          rulesBars,
          h('h3', null, 'Trained model'),
          knnBars,
          h('h3', null, 'Motion signs'),
          motionEl,
          h('details', null, h('summary', null, 'Hand measurements'), featureTable),
        ),
      ),
    ),
  );

  const offFrame = tracker.onFrame(onFrame);
  const offStatus = tracker.onStatus(renderLetters);
  const offModel = knn.onChange(renderLetters);
  renderLetters();
  renderBars(rulesBars, [], false, 'Turn on the camera to see live scores.');
  renderBars(knnBars, [], false, 'Record some letters to train it.');
  motionEl.append(h('div', { class: 'muted' }, 'Try J, Z, yes, no, hello…'));

  return () => {
    clearTimeout(countdownTimer);
    offFrame();
    offStatus();
    offModel();
  };
};
