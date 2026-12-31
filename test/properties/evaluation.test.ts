// The values the other properties compare are the app's own, so a fault that changes both sides alike would pass them all.
// Here the app's values are compared with those of the test's second evaluator, in support.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile, normaliseAngles } from '../../src/core/evaluate.ts';
import type { AngleUnit } from '../../src/core/types.ts';
import { CASE_COUNT, corpus, depthOf, MOST_DEPTH } from './generator.ts';
import { assertOnlyKnownFaults, couldBe, describeFailure, expanded, show, spreadAt, type Failure } from './support.ts';

const TOLERANCE = 1e-9;
/** More points than this excused as a number too large to hold would hide a fault. */
const MOST_OVERFLOWED = 40;

test('every generated expression is at most 5 operations deep', () => {
  for (const one of corpus()) assert.ok(depthOf(one.expr) <= MOST_DEPTH, describeFailure(one, `is ${depthOf(one.expr)} deep`));
});

test('the values are those of the second evaluator, in degrees every 5th time (all 2,000)', (context) => {
  const failures: Failure[] = [];
  let valueCount = 0;
  let degreeCount = 0;
  let overflowedPoints = 0;
  for (const one of corpus()) {
    const curve = expanded(one);
    if (curve === null) continue;
    const unit: AngleUnit = one.index % 5 === 0 ? 'degrees' : 'radians';
    const f = compile(unit === 'degrees' ? normaliseAngles(curve, unit) : curve, one.variable, one.parameters);
    for (const point of one.points) {
      const value = f(point);
      const spread = spreadAt(curve, one.variable, point, one.parameters, unit);
      if (!Number.isNaN(value)) {
        valueCount += 1;
        if (unit === 'degrees') degreeCount += 1;
      }
      // A number too large to hold on the way is the computer running out, and each may run out at a different step.
      if (couldBe(value, spread, TOLERANCE)) continue;
      if (spread.overflows) {
        overflowedPoints += 1;
        continue;
      }
      const what = `in ${unit} the app gives ${value}, the second evaluator ${spread.lowest} to ${spread.highest}`;
      failures.push({ input: show(one.expr), message: describeFailure(one, what, point) });
      break;
    }
  }
  context.diagnostic(`${valueCount} values compared, ${degreeCount} of them in degrees, ${overflowedPoints} differences excused as too large to hold`);
  assert.ok(overflowedPoints <= MOST_OVERFLOWED, `${overflowedPoints} points put down to numbers too large to hold`);
  assertOnlyKnownFaults(failures);
  assert.ok(valueCount >= 10 * CASE_COUNT, `only ${valueCount} values`);
  assert.ok(degreeCount >= 1.5 * CASE_COUNT, `only ${degreeCount} in degrees`);
});
