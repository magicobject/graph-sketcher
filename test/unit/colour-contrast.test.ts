// The colour pairings in base.css, worked out rather than judged by eye (spec 4.4, WCAG AA).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const stylesheet = readFileSync(join(import.meta.dirname, '..', '..', 'src', 'styles', 'base.css'), 'utf8');
const colours = new Map([...stylesheet.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6});/g)].map(([, name = '', hex = '']) => [name, hex]));

function luminance(name: string): number {
  const hex = colours.get(name);
  assert.ok(hex !== undefined, `base.css has no colour --${name}`);
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: string, second: string): number {
  const [light = 0, dark = 0] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

test('text is at least 4.5 to 1', () => {
  const pairs = [['ink', 'white'], ['ink', 'paper'], ['ink', 'dim'], ['soft', 'white'], ['soft', 'paper'], ['soft', 'dim'], ['navy', 'white'], ['navy', 'paper'], ['white', 'navy']] as const;
  for (const [text, background] of pairs) assert.ok(contrast(text, background) >= 4.5, `${text} on ${background}`);
});

test('control edges and focus rings are at least 3 to 1', () => {
  for (const edge of ['soft', 'navy', 'focus'] as const) {
    for (const background of ['white', 'paper', 'dim'] as const) assert.ok(contrast(edge, background) >= 3, `${edge} on ${background}`);
  }
});

test('every curve is at least 5.9 to 1 on the white graph, and the other lines are as spec 4.4 says', () => {
  for (const curve of [1, 2, 3, 4, 5, 6]) assert.ok(contrast(`curve-${curve}`, 'white') >= 5.9, `curve ${curve}`);
  assert.equal(contrast('original', 'white').toFixed(1), '4.4');
  assert.ok(contrast('derived', 'white') >= 6.3);
  assert.ok(contrast('asymptote', 'white') >= 3);
});

/** Each colour's line in base.css: its name, and the comment after its value. */
const comments = [...stylesheet.matchAll(/--([a-z0-9-]+):\s*#[0-9a-f]{6};\s*\/\*([^\n]*?)\*\//g)].map(([, name = '', comment = '']) => ({ name, comment }));

test('every figure recorded beside a colour is the one worked out, to one decimal place', () => {
  const withoutFigures: string[] = [];
  for (const { name, comment } of comments) {
    const figures = [...comment.matchAll(/(\d+\.\d) (?:on|with) ([a-z]+(?:-\d)?)/g)];
    // A figure written any other way would go unchecked.
    assert.equal(figures.length, [...comment.matchAll(/\d+\.\d/g)].length, '--' + name + ': write each figure as "4.5 on white" or "4.5 with ink"');
    for (const [, recorded = '', other = ''] of figures) assert.equal(recorded, contrast(name, other).toFixed(1), '--' + name + ' and --' + other);
    if (figures.length === 0) withoutFigures.push(name);
  }
  assert.equal(comments.length, colours.size, 'every colour has a comment');
  assert.deepEqual(withoutFigures.sort(), ['grid', 'line', 'paper']);
});
