import type { Screen } from '../main';
import { LETTERS, type SignDef, WORDS } from '../recognition/signs';
import { h } from '../ui/dom';
import { topbar } from '../ui/shell';
import { createSignDemo } from '../ui/signDemo';

/** Browse every sign with its picture. Click one to practise just that sign. */
export const mountSigns: Screen = (root) => {
  const demos: { destroy(): void }[] = [];

  const tile = (sign: SignDef) => {
    const demo = createSignDemo();
    demo.setSign(sign);
    demos.push(demo);
    return h(
      'a',
      { class: 'card sign-tile', href: `#/practice?signs=${sign.id}`, title: `Practice ${sign.label}` },
      h('div', { class: 'sign-tile-head' }, h('strong', null, sign.label), h('span', { class: `badge ${sign.kind}` }, sign.kind === 'motion' ? 'move' : 'hold')),
      demo.el,
      h('p', { class: 'small' }, sign.how),
    );
  };

  root.append(
    topbar('practice'),
    h(
      'main',
      { class: 'signs' },
      h(
        'div',
        { class: 'page-head' },
        h('h1', null, 'All signs'),
        h('p', { class: 'muted' }, 'Pictures show a right hand as you’d see it in the camera (a mirror view). Click a sign to practice it.'),
        h('a', { class: 'btn small', href: '#/practice' }, '← Back to practice'),
      ),
      h('h2', null, 'Alphabet'),
      h('div', { class: 'sign-grid' }, ...LETTERS.map(tile)),
      h('h2', null, 'Basic signs'),
      h('div', { class: 'sign-grid' }, ...WORDS.map(tile)),
    ),
  );

  return () => demos.forEach((d) => d.destroy());
};
