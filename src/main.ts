import './style.css';
import { mountHome } from './screens/home';
import { mountPlay } from './screens/play';
import { mountPractice } from './screens/practice';
import { mountSigns } from './screens/signs';
import { mountTrain } from './screens/train';
import { clear } from './ui/dom';

/** A screen renders into `root` and returns a cleanup function. */
export type Screen = (root: HTMLElement, params: URLSearchParams) => () => void;

const ROUTES: Record<string, Screen> = {
  '': mountHome,
  practice: mountPractice,
  signs: mountSigns,
  play: mountPlay,
  train: mountTrain,
};

const root = document.getElementById('app')!;
let cleanup: (() => void) | null = null;

function route() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const screen = ROUTES[path] ?? mountHome;
  cleanup?.();
  clear(root);
  window.scrollTo(0, 0);
  cleanup = screen(root, new URLSearchParams(query));
}

window.addEventListener('hashchange', route);
route();
