// Test plan section 3, property 4, for the parts of core behind the Inverse tool.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findInverseFormula, oneToOnePieces, valuesOnStretch } from '../../src/core/inverse.ts';
import { corpus } from './generator.ts';
import { rangeFor, Robustness } from './never-fails.ts';
import { assertOnlyKnownFaults, expanded } from './support.ts';

test('property 4: inverses never throw, hang or give an infinite number (200 of the 2,000)', (context) => {
  const robustness = new Robustness();
  for (const one of corpus().filter((each) => each.index % 20 === 10 || each.index % 20 === 11)) {
    const curve = expanded(one);
    if (curve === null) continue;
    const { parameters } = one;
    const range = rangeFor(one.index / 20 | 0);
    robustness.call(one, 'oneToOnePieces', () => oneToOnePieces(curve, parameters, range));
    robustness.call(one, 'valuesOnStretch', () => valuesOnStretch(curve, parameters, range));
    robustness.call(one, 'findInverseFormula', () => findInverseFormula(curve, 'radians', parameters, range));
  }
  context.diagnostic(robustness.summary());
  assertOnlyKnownFaults(robustness.failures);
  assert.ok(robustness.fewestCalls() >= 195, `a part was called only ${robustness.fewestCalls()} times`);
});
