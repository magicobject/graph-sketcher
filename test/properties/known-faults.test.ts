// The faults the property tests have found in the app and that are not fixed yet. Kept here in sight, not skipped.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFeatures } from '../../src/core/analyse.ts';
import { parseStatement } from '../../src/core/parse.ts';
import { KNOWN_FAULTS } from './known-faults.ts';

test('there are 2 known faults in the app, and each still happens', () => {
  assert.equal(KNOWN_FAULTS.length, 2);
  for (const { typed } of KNOWN_FAULTS) {
    const result = parseStatement(typed);
    assert.ok(result.ok && result.statement.kind === 'cartesian', `${typed} should be understood`);
    const { features } = findFeatures(result.statement.body, {}, { from: -10, to: 10, includesFrom: true, includesTo: true });
    const hasHeightlessFeature = features.some((feature) => (feature.kind === 'turning-point' || feature.kind === 'inflection') && Number.isNaN(feature.y));
    assert.ok(hasHeightlessFeature, `${typed} no longer has this fault: take it out of known-faults.ts`);
  }
});
