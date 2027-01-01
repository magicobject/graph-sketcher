// Mending a name spelled with the letter keys (spec 4.3, "Mending a name").
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { pressKey, type KeyEdit, type TextState } from '../../src/ui/keypad.ts';

/** Every name that can be spelled from the start with the letter keys. */
const SPELLED_NAMES = ['exp', 'theta', 'tan', 'atan', 'tanh', 'atanh', 'arctan', 'arctanh', 'artanh', 'cbrt'] as const;
const ALPHABET = [...'abcdefghijklmnopqrstuvwxyz'];
const DELETE: KeyEdit = { kind: 'delete' };
const typing = (text: string): KeyEdit => ({ kind: 'insert', text });
const cursorAt = (text: string, at: number): TextState => ({ text, start: at, end: at });
const markedOf = ({ text, start }: TextState): string => `${text.slice(0, start)}_${text.slice(start)}`;

/** "_" is the cursor. */
function press(marked: string, edit: KeyEdit): string {
  const at = marked.indexOf('_');
  return markedOf(pressKey(cursorAt(marked.replace('_', ''), at), edit));
}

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

/** Here the extra letter is part of a longer name, such as "atan" in "aatan", and delete may change a name it is in. */
const IN_A_NAME: ReadonlySet<string> = new Set(['aa_tan', 'aa_tanh', 'ar_tanh', 'ara_tanh', 'arc_tanh', 'arca_tan', 'arca_tanh', 'arco_tan', 'arco_tanh']);

test('every spelled name with one letter too many is mended by deleting it', () => {
  const wrong: string[] = [];
  for (const name of SPELLED_NAMES) {
    for (let at = 0; at <= name.length; at += 1) {
      for (const extra of ALPHABET) {
        for (const tail of name === 'theta' ? ['(x)', ''] : ['(x)']) {
          const [head, rest] = [name.slice(0, at), name.slice(at)];
          const before = `${head}${extra}_${rest}${tail}`;
          const isKeptApart = head !== '' && isAlreadyAName(rest) && !IN_A_NAME.has(`${head}${extra}_${rest}`);
          const wanted = isKeptApart ? `${head}_ ${rest}${tail}` : `${head}_${rest}${tail}`;
          const got = press(before, DELETE);
          if (got !== wanted) wrong.push(`delete on "${before}" gives "${got}", not "${wanted}"`);
        }
      }
    }
  }
  assert.deepEqual(wrong, []);
});

// ---------- Nothing else has changed ----------

/** Whether the letters left and right of a place are what the rule covers, said apart from how the keypad does it. */
function isCovered(left: string, right: string): boolean {
  const [before = ''] = /[a-z]*$/.exec(left) ?? [];
  const [after = ''] = /^[a-z]*/.exec(right) ?? [];
  const word = before + after;
  const hasBracket = word === 'theta' || right.slice(after.length).startsWith('(');
  return after !== '' && !isAlreadyAName(after) && SPELLED_NAMES.some((name) => name === word) && hasBracket;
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
  'sin(x)': 'e8b5a777ed65', 'tan(x)': '8266d8eb7450', 'tanh(x)': '136d64c177cc', 'exp(x)': '518cbe742275', 'cbrt(x)': '68921238f5ec',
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
  'tah(x)': 'da1bc63fb684', 'ta nh(x)': 'fc8cb802e82a', 'tan h(x)': '5180e93c35de', ' atanh(x)': 'd5b66ad0cc6a', 'aanh(x)': 'f4b3f0ccb5dc',
  'a tanh(x)': 'b064a49eadbd', 'atnh(x)': '1353c417231d', 'at anh(x)': '5129b530ab0a', 'atah(x)': '24c3f528cb10', 'ata nh(x)': '23b54580121c',
  'atan(x)': '15fb93d0ab47', 'atan h(x)': 'd768d211261a', 'rctan(x)': '0ab4f69c5eb3', ' arctan(x)': '0ec1d3ad8d4c', 'actan(x)': 'e11aea12636f',
  'a rctan(x)': '08319c3c4053', 'artan(x)': 'e67b8807c755', 'ar ctan(x)': '1266f02f281c', 'arcan(x)': '88d939d368db', 'arc tan(x)': '7715302b685f',
  'arctn(x)': 'de71cd14232a', 'arct an(x)': '095756a2e0cb', 'arcta(x)': 'f02daebc0448', 'arcta n(x)': 'c21840a6d5aa', 'rctanh(x)': 'a6c7f747d085',
  ' arctanh(x)': '37edb2515f30', 'actanh(x)': '5df3cb2e2886', 'a rctanh(x)': '3a051205bcb1', 'artanh(x)': '17e769c7fbe8', 'ar ctanh(x)': '378c2cbd386f',
  'arcanh(x)': '4161110fbdd6', 'arc tanh(x)': 'bc25227e945c', 'arctnh(x)': 'a905d4ce44c3', 'arct anh(x)': '33ec9ca55f8f', 'arctah(x)': '908f973b979a',
  'arcta nh(x)': 'a471d29ec04d', 'arctan(x)': '468b449643ce', 'arctan h(x)': '160420c25be7', 'rtanh(x)': '7b3f902439b2', ' artanh(x)': '5795a9e7af6d',
  'atanh(x)': 'd558e9e676e3', 'a rtanh(x)': '80216476e724', 'aranh(x)': '8bc223ed14ab', 'ar tanh(x)': 'e9d348fc81a1', 'artnh(x)': 'ed3c680175fc',
  'art anh(x)': 'd41988598c13', 'artah(x)': 'd9e81554c961', 'arta nh(x)': 'e5526f917578', 'artan h(x)': '6d0f105618f6', 'brt(x)': 'b24e3abbf321',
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
        if (!isCovered(line.slice(0, at) + put, line.slice(at))) results.push(press(marked, typing(put)));
      }
      if (!isCovered(line.slice(0, Math.max(0, at - 1)), line.slice(at))) results.push(press(marked, DELETE));
    }
    now[line] = createHash('sha256').update(results.join('\n')).digest('hex').slice(0, 12);
  }
  assert.deepEqual(now, BEFORE_MENDING);
});
