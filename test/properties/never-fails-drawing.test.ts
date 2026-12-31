// Test plan section 3, property 4, for drawing: every kind of curve, in ordinary, narrow, wide and far-off windows.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultRange, sampleCartesian, sampleParametric, samplePolar, sampleSideways } from '../../src/core/sample.ts';
import { sampleImplicit, sampleRegion } from '../../src/core/sample-grid.ts';
import type { Relation } from '../../src/core/types.ts';
import { corpus } from './generator.ts';
import { Robustness, viewFor } from './never-fails.ts';
import { assertOnlyKnownFaults, expanded } from './support.ts';

const RELATIONS: readonly Relation[] = ['less', 'lessOrEqual', 'greater', 'greaterOrEqual'];

test('property 4: drawing never throws, hangs or gives an infinite coordinate (200 of the 2,000)', (context) => {
  const robustness = new Robustness();
  for (const one of corpus().filter((each) => each.index % 20 === 2 || each.index % 20 === 3)) {
    const curve = expanded(one);
    if (curve === null) continue;
    const { parameters } = one;
    const other = one.definitions.g;
    const group = one.index / 20 | 0;
    const view = viewFor(group);
    const relation = RELATIONS[group % RELATIONS.length] ?? 'less';
    robustness.call(one, 'sampleCartesian', () => sampleCartesian(curve, parameters, view));
    robustness.call(one, 'sampleSideways', () => sampleSideways(curve, parameters, null, view));
    robustness.call(one, 'samplePolar', () => samplePolar(curve, parameters, defaultRange('polar', [curve], 'radians'), view));
    robustness.call(one, 'sampleParametric', () => sampleParametric(curve, other, parameters, defaultRange('parametric', [curve, other], 'radians'), view));
    // A case in x against one in x makes an equation in x alone, so the other side is put in y.
    const inY = { kind: 'binary', operator: 'subtract', left: { kind: 'variable', name: 'y' }, right: other } as const;
    robustness.call(one, 'sampleImplicit', () => sampleImplicit(inY, curve, parameters, view));
    robustness.call(one, 'sampleRegion', () => sampleRegion(inY, relation, curve, parameters, view));
  }
  context.diagnostic(robustness.summary());
  assert.ok(robustness.fewestCalls() >= 195, `a part was called only ${robustness.fewestCalls()} times`);
  assertOnlyKnownFaults(robustness.failures);
});
