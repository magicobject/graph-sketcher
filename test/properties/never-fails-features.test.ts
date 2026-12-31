// Test plan section 3, property 4, for the searching parts of core.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFeatures, findIntersections, findZeros } from '../../src/core/analyse.ts';
import { findTroubleSpots, stretchesWithValues } from '../../src/core/trouble-spots.ts';
import { corpus } from './generator.ts';
import { KNOWN_FAULTS } from './known-faults.ts';
import { rangeFor, Robustness } from './never-fails.ts';
import { assertOnlyKnownFaults, expanded } from './support.ts';

// Property 4 for features, zeros, breaks and crossings. They are slow (20 to 30 ms a call), so every 10th expression.
test('property 4: searching for features never throws, hangs or gives an infinite coordinate (200 of the 2,000)', (context) => {
  const robustness = new Robustness();
  for (const one of corpus().filter((each) => each.index % 20 === 0 || each.index % 20 === 1)) {
    const curve = expanded(one);
    if (curve === null) continue;
    const { parameters } = one;
    const range = rangeFor(one.index / 20 | 0);
    robustness.call(one, 'findFeatures', () => findFeatures(curve, parameters, range));
    robustness.call(one, 'findZeros', () => findZeros(curve, parameters, range));
    robustness.call(one, 'findTroubleSpots', () => findTroubleSpots(curve, parameters, range));
    robustness.call(one, 'stretchesWithValues', () => stretchesWithValues(curve, parameters, range));
    robustness.call(one, 'findIntersections', () => findIntersections(curve, one.definitions.g, parameters, range));
  }
  context.diagnostic(robustness.summary());
  assertOnlyKnownFaults(robustness.failures, KNOWN_FAULTS);
  assert.ok(robustness.fewestCalls() >= 195, `a part was called only ${robustness.fewestCalls()} times`);
});
