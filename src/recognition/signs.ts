/**
 * The catalog of everything HandHop can ask a learner to sign.
 *
 * kind:
 *   'static' — a held handshape (recognised frame-by-frame)
 *   'motion' — needs movement over time (J, Z, and the basic word signs)
 */
export type SignKind = 'static' | 'motion';
export type SignCategory = 'letter' | 'word';

export interface SignDef {
  id: string;
  /** What we show on screen. */
  label: string;
  category: SignCategory;
  kind: SignKind;
  /** Plain-language description of how to make the sign. */
  how: string;
}

const letter = (id: string, how: string, kind: SignKind = 'static'): SignDef => ({
  id,
  label: id,
  category: 'letter',
  kind,
  how,
});

const word = (id: string, label: string, how: string): SignDef => ({
  id,
  label,
  category: 'word',
  kind: 'motion',
  how,
});

export const LETTERS: SignDef[] = [
  letter('A', 'Make a fist. Rest your thumb straight up against the side of your index finger.'),
  letter('B', 'Hold your four fingers straight up and together. Fold your thumb across your palm.'),
  letter('C', 'Curve your fingers and thumb into a C, as if holding a cup.'),
  letter('D', 'Point your index finger up. Touch your middle fingertip to your thumb to make a circle.'),
  letter('E', 'Curl your fingertips down so they rest on your thumb, which is tucked across your palm.'),
  letter('F', 'Touch your index fingertip to your thumb tip. Hold your other three fingers up and spread.'),
  letter('G', 'Turn your hand sideways. Point your index finger to the side with your thumb parallel to it.'),
  letter('H', 'Turn your hand sideways. Point your index and middle fingers to the side, held together.'),
  letter('I', 'Raise your pinky. Curl your other fingers with your thumb across them.'),
  letter('J', 'Make an I, then draw a J in the air with your pinky: down, then curve.', 'motion'),
  letter('K', 'Raise your index and middle fingers in a V. Put your thumb up between them, touching your middle finger.'),
  letter('L', 'Point your index finger up and your thumb out to the side, making an L.'),
  letter('M', 'Tuck your thumb under your index, middle, and ring fingers.'),
  letter('N', 'Tuck your thumb under your index and middle fingers.'),
  letter('O', 'Curve all your fingers so their tips touch your thumb tip, making an O.'),
  letter('P', 'Make a K, then tip your hand forward so your middle finger points down.'),
  letter('Q', 'Make a G, then point your index finger and thumb down.'),
  letter('R', 'Cross your middle finger over your index finger, like crossing your fingers.'),
  letter('S', 'Make a fist with your thumb wrapped across the front of your fingers.'),
  letter('T', 'Make a fist with your thumb tucked between your index and middle fingers.'),
  letter('U', 'Raise your index and middle fingers straight up, held together.'),
  letter('V', 'Raise your index and middle fingers straight up, spread apart in a V.'),
  letter('W', 'Raise your index, middle, and ring fingers, spread apart. Hold your pinky down with your thumb.'),
  letter('X', 'Raise your index finger and bend it into a hook. Curl your other fingers.'),
  letter('Y', 'Stick out your thumb and pinky. Curl your middle three fingers.'),
  letter('Z', 'Point your index finger and draw a Z in the air.', 'motion'),
];

export const WORDS: SignDef[] = [
  word('hello', 'hello', 'Flat hand at your forehead like a salute, then move it out and away from your head.'),
  word('thank_you', 'thank you', 'Flat hand with fingertips at your chin, then move it forward and down.'),
  word('please', 'please', 'Flat hand on your chest, palm in. Rub it in a circle.'),
  word('sorry', 'sorry', 'Fist on your chest. Rub it in a circle.'),
  word('yes', 'yes', 'Make a fist and nod it up and down, like a nodding head.'),
  word('no', 'no', 'Hold out your index and middle fingers and thumb, then snap them closed together.'),
];

export const ALL_SIGNS: SignDef[] = [...LETTERS, ...WORDS];

const byId = new Map(ALL_SIGNS.map((s) => [s.id, s]));
export function getSign(id: string): SignDef {
  const s = byId.get(id);
  if (!s) throw new Error(`Unknown sign: ${id}`);
  return s;
}

/** Letters recognised from a single frame (everything except J and Z). */
export const STATIC_LETTER_IDS = LETTERS.filter((l) => l.kind === 'static').map((l) => l.id);

export interface Deck {
  id: string;
  name: string;
  signs: SignDef[];
}

export const DECKS: Deck[] = [
  { id: 'alphabet', name: 'Alphabet A–Z', signs: LETTERS },
  { id: 'words', name: 'Basic signs', signs: WORDS },
  {
    id: 'lookalikes',
    name: 'Look-alikes',
    signs: ['A', 'S', 'T', 'M', 'N', 'E', 'U', 'V', 'R'].map(getSign),
  },
  { id: 'everything', name: 'Everything', signs: ALL_SIGNS },
];

export function getDeck(id: string): Deck {
  return DECKS.find((d) => d.id === id) ?? DECKS[0];
}
