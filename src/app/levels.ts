// What differs between the three levels: the graph already on the page at a first visit, and six examples to tap.
import type { Level } from '../core/types.ts';

export const FIRST_GRAPH: Readonly<Record<Level, string>> = {
  gcse: 'y = 2x + 1',
  'a-level': 'y = x^2 - 4',
  further: 'r = 1 + cos \u03b8',
};

export const EXAMPLES: Readonly<Record<Level, readonly string[]>> = {
  gcse: ['y = 2x + 1', 'y = x^2 - 4x + 3', 'y = x^3 - 4x', 'y = 1/x', 'x^2 + y^2 = 25', 'y = sin x'],
  'a-level': ['y = x^2 - 4', 'y = 1/(x - 1) + 2', 'y = e^x - 2', 'y = ln(x + 3)', 'y = |2x - 3|', 'y = sin 2x'],
  further: ['r = 1 + cos \u03b8', 'r = 1 + 2cos \u03b8', 'r = sin 3\u03b8', 'y = cosh x', 'y = (x^2 - 1)/(x - 2)', '(3cos t, 2sin t)'],
};

export const LEVEL_NAMES: Readonly<Record<Level, string>> = { gcse: 'GCSE', 'a-level': 'A-level', further: 'Further' };
