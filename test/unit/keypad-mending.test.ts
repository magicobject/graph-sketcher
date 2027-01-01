// Mending a name spelled with the letter keys (spec 4.3, "Mending a name").
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { keypadRows, pressKey, type KeyEdit, type TextState } from '../../src/ui/keypad.ts';
import { LEVELS } from '../../src/core/link.ts';

/** Every name that can be spelled from the start with the letter keys. */
const SPELLED_NAMES = ['exp', 'theta', 'tan', 'atan', 'tanh', 'atanh', 'arctan', 'arctanh', 'artanh', 'cbrt'] as const;
const ALPHABET = [...'abcdefghijklmnopqrstuvwxyz'];
const DELETE: KeyEdit = { kind: 'delete' };
const typing = (text: string): KeyEdit => ({ kind: 'insert', text });
const cursorAt = (text: string, at: number): TextState => ({ text, start: at, end: at });
const markedOf = ({ text, start }: TextState): string => `${text.slice(0, start)}_${text.slice(start)}`;

/** "_" is the cursor. */
const stateOf = (marked: string): TextState => cursorAt(marked.replace('_', ''), marked.indexOf('_'));
/** One key after another, each on what the last one left, as the keypad does it. */
const pressAll = (marked: string, edits: readonly KeyEdit[]): string => markedOf(edits.reduce(pressKey, stateOf(marked)));
const press = (marked: string, edit: KeyEdit): string => pressAll(marked, [edit]);
const lettersOf = (word: string): readonly KeyEdit[] => [...word].map(typing);

const MENDED: readonly (readonly [string, KeyEdit, string])[] = [
  ['e_p(x)', typing('x'), 'ex_p(x)'],
  ['exq_p(x)', DELETE, 'ex_p(x)'],
  ['t_n(x)', typing('a'), 'ta_n(x)'],
  ['c_rt(x)', typing('b'), 'cb_rt(x)'],
  ['te_ta', typing('h'), 'teh_ta'],
  ['te_ta(x)', typing('h'), 'teh_ta(x)'],
  ['theq_ta', DELETE, 'the_ta'],
  ['_xp(x)', typing('e'), 'e_xp(x)'],
  ['2e_p(x)+1', typing('x'), '2ex_p(x)+1'],
  // Delete takes out the space that kept the halves apart.
  ['ex _p(x)', DELETE, 'ex_p(x)'],
  ['t _heta', DELETE, 't_heta'],
];
for (const [before, edit, after] of MENDED) {
  test(`mending: ${edit.kind === 'insert' ? edit.text : 'delete'} on "${before}" gives "${after}"`, () => assert.equal(press(before, edit), after));
}

const NOT_MENDED: readonly (readonly [string, KeyEdit, string])[] = [
  // What follows is already a whole name.
  ['_sin(x)', typing('x'), 'x_sin(x)'],
  ['_tan(x)', typing('a'), 'a_ tan(x)'],
  ['_tanh(x)', typing('a'), 'a_ tanh(x)'],
  ['a _tan(x)', DELETE, 'a_ tan(x)'],
  // No bracket follows, so the letters stay a product.
  ['_p', typing('x'), 'x_p'],
  ['e_p', typing('x'), 'ex_ p'],
  // The letters before already end in a whole name.
  ['tan\u00d7_h(x)', DELETE, 'tan_ h(x)'],
  ['tan _h(x)', DELETE, 'tan_ h(x)'],
  ['tanq_h(x)', DELETE, 'tan_ h(x)'],
  // Taking out a sign never makes a name.
  ['ex+_p(x)', DELETE, 'ex_ p(x)'],
  ['ex\u00d7_p(x+1)', DELETE, 'ex_ p(x+1)'],
  ['ta+_n(x+1)', DELETE, 'ta_ n(x+1)'],
  // The letters make no spelled name, or more than one name's worth.
  ['a_(x+1)', typing('x'), 'ax_(x+1)'],
  ['xe_p(x)', typing('x'), 'xex_ p(x)'],
];
for (const [before, edit, after] of NOT_MENDED) {
  test(`not mending: ${edit.kind === 'insert' ? edit.text : 'delete'} on "${before}" gives "${after}"`, () => assert.equal(press(before, edit), after));
}

/** A whole name already there keeps its letters and stays apart from what is typed before it. */
const isAlreadyAName = (letters: string): boolean => letters === 'tan' || letters === 'tanh';

/**
 * Typing the missing letter back gives the name, except in these. Before a whole name the letter is times it; nothing
 * is typed between a whole name and its bracket; and no key changes the letters of a name, as "atanh" already is.
 */
const NOT_GIVEN_BACK: Readonly<Record<string, string>> = {
  '_tan(x) a': 'a_ tan(x)',
  '_tanh(x) a': 'a_ tanh(x)',
  'ar_tan(x) c': 'arc_ tan(x)',
  'ar_tanh(x) c': 'ar_tanh(x)',
  'a_tanh(x) r': 'a_tanh(x)',
  'tan_(x) h': 'tan_(x)',
  'atan_(x) h': 'atan_(x)',
  'arctan_(x) h': 'arctan_(x)',
  'artan_(x) h': 'artan_(x)',
};

test('every spelled name with one letter missing is mended by typing it', () => {
  const wrong: string[] = [];
  for (const name of SPELLED_NAMES) {
    for (const [at, letter] of [...name].entries()) {
      for (const tail of name === 'theta' ? ['(x)', ''] : ['(x)']) {
        const broken = name.slice(0, at) + name.slice(at + 1) + tail;
        const before = markedOf(cursorAt(broken, at));
        const wanted = NOT_GIVEN_BACK[`${before} ${letter}`] ?? markedOf(cursorAt(name + tail, at + 1));
        const got = press(before, typing(letter));
        if (got !== wanted) wrong.push(`${letter} on "${before}" gives "${got}", not "${wanted}"`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});

/** Letters that end in a whole name already are left as they are. */
const endsInAName = (letters: string): boolean => /(?:tan|tanh|exp|theta|cbrt)$/.test(letters);

/** Here the extra letter is part of a longer name, such as "atan" in "aatan", and delete may change a name it is in. */
const IN_A_NAME: ReadonlySet<string> = new Set(['aa_tan', 'aa_tanh', 'ar_tanh', 'ara_tanh', 'arc_tanh', 'arca_tan', 'arca_tanh', 'arco_tan', 'arco_tanh', 'tanh_h', 'atanh_h', 'arctanh_h', 'artanh_h']);

test('every spelled name with one letter too many is mended by deleting it', () => {
  const wrong: string[] = [];
  for (const name of SPELLED_NAMES) {
    for (let at = 0; at <= name.length; at += 1) {
      for (const extra of ALPHABET) {
        for (const tail of name === 'theta' ? ['(x)', ''] : ['(x)']) {
          const [head, rest] = [name.slice(0, at), name.slice(at)];
          const before = `${head}${extra}_${rest}${tail}`;
          const isAfterAName = rest !== '' && endsInAName(head);
          const isKeptApart = head !== '' && (isAlreadyAName(rest) || isAfterAName) && !IN_A_NAME.has(`${head}${extra}_${rest}`);
          const wanted = isKeptApart ? `${head}_ ${rest}${tail}` : `${head}_${rest}${tail}`;
          const got = press(before, DELETE);
          if (got !== wanted) wrong.push(`delete on "${before}" gives "${got}", not "${wanted}"`);
        }
      }
    }
  }
  assert.deepEqual(wrong, []);
});

// ---------- The next key can undo a mend ----------

/** "_" is the cursor: the keys, and what they leave. The first of each makes a mend that the next key would fall into. */
const UNDONE: readonly (readonly [string, readonly KeyEdit[], string])[] = [
  ['y=_p(x+1)', [...lettersOf('ex'), typing('+')], 'y=ex+_ p(x+1)'],
  ['y=_p(x+1)', [...lettersOf('ex'), typing('\u00d7')], 'y=ex\u00d7_ p(x+1)'],
  ['_n(x)', [...lettersOf('ta'), typing('n'), typing('(')], 'tan(_ n(x)'],
  ['y=_h(x+1)', [...lettersOf('tan'), typing('(')], 'y=tan(_ h(x+1)'],
  ['y=_p(x+1)', [...lettersOf('ex'), typing('2')], 'y=ex2_ p(x+1)'],
  ['y=_p(x+1)', [...lettersOf('ex'), { kind: 'function', before: 'sin(', after: ')' }], 'y=ex sin(_) p(x+1)'],
  ['y=_p(x+1)', [...lettersOf('ex'), { kind: 'power', exponent: '2' }], 'y=ex^2_ p(x+1)'],
  ['e_p(x)', [typing('x'), { kind: 'reciprocal' }], 'ex\u00d7(1/x)_ p(x)'],
  ['exq_p(x)', [DELETE, typing('+')], 'ex+_ p(x)'],
  // A name being typed in front, which "theta" mends too soon as it needs no bracket.
  ['y=_a(x+1)', lettersOf('theta('), 'y=theta(_ a(x+1)'],
  // A key that has somewhere to go leaves the mend alone.
  ['e_p(x)', [typing('x'), { kind: 'right' }], 'exp_(x)'],
  ['e_p(x)', [typing('x'), { kind: 'left' }], 'e_xp(x)'],
];
for (const [before, edits, after] of UNDONE) {
  test(`after a mend: ${edits.map((edit) => (edit.kind === 'insert' ? edit.text : edit.kind)).join(' ')} on "${before}" gives "${after}"`, () => assert.equal(pressAll(before, edits), after));
}

test('only a mend is undone: a name typed or moved into stays unbroken', () => {
  assert.equal(pressAll('si_n(x)', [typing('+')]), 'si_n(x)');
  assert.equal(pressAll('', [...lettersOf('tan'), { kind: 'left' }, typing('+')]), 'ta_n');
  assert.equal(pressAll('e_p(x)', [typing('x'), { kind: 'left' }, { kind: 'right' }, typing('+')]), 'ex_p(x)');
  assert.equal(pressAll('y=_p(x)', [...lettersOf('ex'), { kind: 'left' }, typing('+')]), 'y=e_xp(x)');
});

const LETTER_KEYS = [...'abcdehkmnpqtrxy'];
const PRODUCTS: readonly string[] = LETTER_KEYS.flatMap((first) => [first, ...LETTER_KEYS.flatMap((second) => [first + second, ...LETTER_KEYS.map((third) => first + second + third)])]);
const digestOf = (results: readonly string[]): string => createHash('sha256').update(results.join('\n')).digest('hex').slice(0, 12);

/** What typing each name and "(" in front of each product gave before names could be mended. */
const TYPED_IN_FRONT: Readonly<Record<string, string>> = {
  'exp': 'e60c4c3aa20c', 'theta': '1cf08e7c23ee', 'tan': '68b58ba8316c', 'atan': '04e82998213f', 'tanh': '534e1cdf5529',
  'atanh': '74f3a75ac219', 'arctan': '855fc81996df', 'arctanh': 'e01d96682a45', 'artanh': '80ea10303854', 'cbrt': '24efc87cb363',
};

test('a name and "(" typed in front of any product of letters give what they gave before', () => {
  const now = Object.fromEntries(SPELLED_NAMES.map((name) => [name, digestOf(PRODUCTS.map((product) => pressAll(`y=_${product}(x+1)`, lettersOf(`${name}(`))))]));
  assert.deepEqual(now, TYPED_IN_FRONT);
});

/** Every key that changes the text or moves the cursor, once each. */
const EVERY_KEY: readonly KeyEdit[] = [...new Map(LEVELS.flatMap((level) => (['numbers', 'functions', 'letters'] as const).flatMap((page) => [false, true]
  .flatMap((isHyperbolic) => keypadRows({ page, level, isHyperbolic }).flat())))
  .flatMap(({ does }) => (does.kind === 'command' ? [] : [[JSON.stringify(does), does] as const]))).values()];
const isSame = (one: TextState, other: TextState): boolean => one.text === other.text && one.start === other.start && one.end === other.end;

test('straight after a mend, no key is dead that would work with the letters apart', () => {
  // A walk that is the same every time, over lines that letters, deletes and moves can mend.
  let seed = 12345;
  const next = (count: number): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * count);
  };
  const walked = [...lettersOf('exptancbrthq'), DELETE, DELETE, { kind: 'left' }, { kind: 'right' }] as const;
  const lines = ['ep(x)', 'tn(x+1)', 'y=ex+p(x)', 'teta', 'crt(x)', 'y=h(x)', 'xp(x)', 'actan(x)', 'arctnh(x)', 'y=p(x+1)', 'r=theta', 'sin ax'];
  const dead: string[] = [];
  let mends = 0;
  for (let walk = 0; walk < 40_000; walk += 1) {
    const line = lines[next(lines.length)] ?? '';
    let state = cursorAt(line, next(line.length + 1));
    for (let step = 0; step < 10; step += 1) {
      state = pressKey(state, walked[next(walked.length)] ?? DELETE);
      if (state.isMended !== true) continue;
      mends += 1;
      const apart = cursorAt(`${state.text.slice(0, state.start)} ${state.text.slice(state.start)}`, state.start);
      for (const edit of EVERY_KEY) {
        if (isSame(pressKey(state, edit), state) && !isSame(pressKey(apart, edit), apart)) dead.push(`${JSON.stringify(edit)} on "${markedOf(state)}"`);
      }
    }
  }
  assert.ok(mends > 500, `only ${mends} mends were tried`);
  assert.deepEqual([...new Set(dead)], []);
});

// ---------- Nothing else has changed ----------

/** Whether the letters left and right of a place are what the rule covers, said apart from how the keypad does it. */
function isCovered(left: string, put: string, right: string): boolean {
  const [before = ''] = /[a-z]*$/.exec(left + put) ?? [];
  const [after = ''] = /^[a-z]*/.exec(right) ?? [];
  const word = before + after;
  const hasBracket = word === 'theta' || right.slice(after.length).startsWith('(');
  return after !== '' && !isAlreadyAName(after) && !endsInAName(left) && SPELLED_NAMES.some((name) => name === word) && hasBracket;
}

/** Lines a student might have, and every spelled name with a letter gone or apart from the rest. */
const LINES: readonly string[] = [...new Set([
  'sin(x)', 'tan(x)', 'tanh(x)', 'exp(x)', 'cbrt(x)', 'ln(x)', 'an(x)', 'ax(x+1)', 'a(x+1)', 'xe p(x)', 'ex p', 'ep x', 'teta x', 'sin x', 'sin ax', 'sin h',
  'y=xsin(x)', 'a\u00d7sin(x)', 'a sin(x)', 'p(x)', 'hk(x)', 'f(x)', "f'(x)", '|x|', 'x^2', 'sin^2()', 'log_2(x)', 'y=2ex(x)',
  ...SPELLED_NAMES.flatMap((name) => [...name].flatMap((_, at) => [`${name.slice(0, at)}${name.slice(at + 1)}(x)`, `${name.slice(0, at)} ${name.slice(at)}(x)`])),
])];
const TYPED = [...'abcdehkmnpqtrxy', '2', ')', '+'];

/** What the keys did on each line before names could be mended: a digest of every case the rule does not cover. */
const BEFORE_MENDING: Readonly<Record<string, string>> = {
  'sin(x)': 'e8b5a777ed65', 'tan(x)': '8266d8eb7450', 'tanh(x)': '136d64c177cc', 'exp(x)': '09791df3207a', 'cbrt(x)': '17590994ba4d',
  'ln(x)': '262d0c193dad', 'an(x)': 'e7a6b94166c8', 'ax(x+1)': '12344c75ef7c', 'a(x+1)': '97c7705b6e16', 'xe p(x)': '7894c33fb81f',
  'ex p': 'a82e00e4192e', 'ep x': '116b78ef9df3', 'teta x': 'cf742bb82430', 'sin x': '0a599ef66a3e', 'sin ax': '4f019fb5c212',
  'sin h': '953ea71616aa', 'y=xsin(x)': '0002d867089b', 'a\u00d7sin(x)': '73b60234ab04', 'a sin(x)': '0ab90453dc97', 'p(x)': 'a8c530cf02b5',
  'hk(x)': '72e46e41ae54', 'f(x)': '5406011f97b8', "f'(x)": '901be9d4f87d', '|x|': 'd1917920c9bc', 'x^2': '5baaa13ce567',
  'sin^2()': 'aecc9f804410', 'log_2(x)': 'b9b1e49129ac', 'y=2ex(x)': '04ccea96e864', 'xp(x)': '66f5087e8c51', ' exp(x)': '6443168ea84c',
  'ep(x)': 'c5d7fd3a2077', 'e xp(x)': '111c881bc331', 'ex(x)': 'b75801f823f0', 'ex p(x)': '890be78ec1cd', 'heta(x)': '64c3bb73455b',
  ' theta(x)': '710a92b39fa0', 'teta(x)': 'e441e41bef45', 't heta(x)': '14c6d3c80c17', 'thta(x)': '4ed197b4e837', 'th eta(x)': '68e3f80719d1',
  'thea(x)': '650804fb004f', 'the ta(x)': 'fc4ec48f4342', 'thet(x)': 'a2bf921d53a7', 'thet a(x)': 'bd100baf7edc', ' tan(x)': '0be1a2715778',
  'tn(x)': 'b710b4033dad', 't an(x)': '55b25b46b27a', 'ta(x)': 'b03b7e8387b2', 'ta n(x)': '7401734e48d1', ' atan(x)': '932ec5a16ac7',
  'aan(x)': '44a2f5da5806', 'a tan(x)': 'a653a6aa5568', 'atn(x)': 'f229705a5ad3', 'at an(x)': 'fea30d870fcf', 'ata(x)': '28a7efe7dd1b',
  'ata n(x)': '3a1cd1d2182b', 'anh(x)': '7b8e455323c1', ' tanh(x)': 'b94a9e123be8', 'tnh(x)': 'ddcfc78bc18d', 't anh(x)': '9c984fc16111',
  'tah(x)': 'da1bc63fb684', 'ta nh(x)': 'fc8cb802e82a', 'tan h(x)': '68721cc5e4cf', ' atanh(x)': 'd5b66ad0cc6a', 'aanh(x)': 'f4b3f0ccb5dc',
  'a tanh(x)': 'b064a49eadbd', 'atnh(x)': '1353c417231d', 'at anh(x)': '5129b530ab0a', 'atah(x)': '24c3f528cb10', 'ata nh(x)': '23b54580121c',
  'atan(x)': '8e669f4f84ea', 'atan h(x)': '5a9d95da172c', 'rctan(x)': '0ab4f69c5eb3', ' arctan(x)': '0ec1d3ad8d4c', 'actan(x)': 'e11aea12636f',
  'a rctan(x)': '08319c3c4053', 'artan(x)': 'e67b8807c755', 'ar ctan(x)': '1266f02f281c', 'arcan(x)': '88d939d368db', 'arc tan(x)': '7715302b685f',
  'arctn(x)': 'de71cd14232a', 'arct an(x)': '095756a2e0cb', 'arcta(x)': 'f02daebc0448', 'arcta n(x)': 'c21840a6d5aa', 'rctanh(x)': 'a6c7f747d085',
  ' arctanh(x)': '37edb2515f30', 'actanh(x)': '5df3cb2e2886', 'a rctanh(x)': '3a051205bcb1', 'artanh(x)': 'd591f9c1d3ac', 'ar ctanh(x)': '378c2cbd386f',
  'arcanh(x)': '4161110fbdd6', 'arc tanh(x)': 'bc25227e945c', 'arctnh(x)': 'a905d4ce44c3', 'arct anh(x)': '33ec9ca55f8f', 'arctah(x)': '908f973b979a',
  'arcta nh(x)': 'a471d29ec04d', 'arctan(x)': '3220bd01ec0d', 'arctan h(x)': '389fae305dbb', 'rtanh(x)': '7b3f902439b2', ' artanh(x)': '5795a9e7af6d',
  'atanh(x)': '8e8d09901c6c', 'a rtanh(x)': '80216476e724', 'aranh(x)': '8bc223ed14ab', 'ar tanh(x)': 'e9d348fc81a1', 'artnh(x)': 'ed3c680175fc',
  'art anh(x)': 'd41988598c13', 'artah(x)': 'd9e81554c961', 'arta nh(x)': 'e5526f917578', 'artan h(x)': '88431303ba04', 'brt(x)': 'b24e3abbf321',
  ' cbrt(x)': '57ecd8ae2908', 'crt(x)': 'b2e5257d519d', 'c brt(x)': 'c31c2d8b6a20', 'cbt(x)': '097a63a0bdd7', 'cb rt(x)': '9fa89a58273c',
  'cbr(x)': '7432a622cb00', 'cbr t(x)': '3c9853dd70f4',
};

test('a key does what it did before wherever the rule does not apply', () => {
  const now: Record<string, string> = {};
  for (const line of LINES) {
    const results: string[] = [];
    for (let at = 0; at <= line.length; at += 1) {
      const marked = markedOf(cursorAt(line, at));
      for (const put of TYPED) {
        if (!isCovered(line.slice(0, at), put, line.slice(at))) results.push(press(marked, typing(put)));
      }
      // Delete mends only when what it takes out is a letter or a space.
      const isMendingDelete = /[a-z ]/.test(line[at - 1] ?? '') && isCovered(line.slice(0, Math.max(0, at - 1)), '', line.slice(at));
      if (!isMendingDelete) results.push(press(marked, DELETE));
    }
    now[line] = digestOf(results);
  }
  assert.deepEqual(now, BEFORE_MENDING);
});
