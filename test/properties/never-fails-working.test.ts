// Test plan section 3, property 4, for the quick parts of core (all 2,000 expressions) and for areas (every 10th).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { differentiate, simplify } from '../../src/core/differentiate.ts';
import { compile, compileInXAndY, normaliseAngles } from '../../src/core/evaluate.ts';
import { recogniseExact, toMathNode, toPlainText, toSpokenText } from '../../src/core/format.ts';
import { areaBetweenCurves, areaUnderCurve, polarArea, runningTotal, trapeziumRule } from '../../src/core/integrate.ts';
import { restrictTo, substituteParameters } from '../../src/core/references.ts';
import { applySteps, describeStep, movePoint } from '../../src/core/transform.ts';
import type { TransformStep } from '../../src/core/types.ts';
import { axisTicks, fitWindow } from '../../src/core/view.ts';
import { CASE_COUNT, corpus } from './generator.ts';
import { rangeFor, Robustness, VIEWS } from './never-fails.ts';
import { assertOnlyKnownFaults, expanded } from './support.ts';

const EXTREME_INPUTS = [0, -0, 1e-320, -1e-320, 1e308, -1e308, 1e15, 709.8, -745.2, 90, 1.5707963267948966];
const STEPS: readonly TransformStep[] = [
  { kind: 'translate', right: 3, up: -2 }, { kind: 'translate', right: 0.1, up: Math.PI / 6 },
  { kind: 'stretch-x', factor: -0.5 }, { kind: 'stretch-y', factor: 1000 }, { kind: 'reflect-in-x-axis' }, { kind: 'reflect-in-y-axis' },
  { kind: 'modulus-of-output' }, { kind: 'modulus-of-input' }, { kind: 'reciprocal' },
];

test('property 4: values, tidying, writing and transforming never throw, hang or give infinity (all 2,000)', (context) => {
  const robustness = new Robustness();
  for (const one of corpus()) {
    const curve = expanded(one);
    if (curve === null) continue;
    const { parameters, variable } = one;
    const step = STEPS[one.index % STEPS.length] ?? { kind: 'reciprocal' };
    robustness.call(one, 'compile', () => {
      const f = compile(curve, variable, parameters);
      // NaN is how a gap is said. Infinity is never allowed.
      return [...one.points, ...EXTREME_INPUTS].map(f).filter((value) => !Number.isNaN(value));
    });
    robustness.call(one, 'compileInXAndY', () => {
      const f = compileInXAndY(curve, parameters);
      return EXTREME_INPUTS.map((input) => f(input, input)).filter((value) => !Number.isNaN(value));
    });
    // Expressions are not coordinates, so what they return is not looked into.
    robustness.call(one, 'normaliseAngles', () => void normaliseAngles(one.expr, 'degrees'));
    robustness.call(one, 'simplify', () => void simplify(one.expr));
    robustness.call(one, 'differentiate', () => void differentiate(differentiate(curve, variable), variable));
    robustness.call(one, 'substituteParameters', () => void substituteParameters(curve, parameters));
    robustness.call(one, 'applySteps', () => void applySteps(restrictTo(one.expr, one.index % 7 === 0 ? rangeFor(one.index) : null), [step]));
    robustness.call(one, 'toPlainText', () => toPlainText(one.expr));
    robustness.call(one, 'toSpokenText', () => toSpokenText(one.expr));
    robustness.call(one, 'toMathNode', () => toMathNode(one.expr));
    const f = compile(curve, variable, parameters);
    const points = one.points.map((x) => ({ x, y: f(x) })).filter((point) => !Number.isNaN(point.y));
    robustness.call(one, 'recogniseExact', () => points.map((point) => recogniseExact(point.y)?.value ?? null));
    robustness.call(one, 'describeStep', () => describeStep(step));
    robustness.call(one, 'movePoint', () => points.map((point) => movePoint(point, step)));
    robustness.call(one, 'fitWindow', () => {
      const view = fitWindow(points, 4, 800, 640, one.index % 2 === 0);
      return [view, axisTicks(view.left, view.right, view.widthPx, 'decimal', 60), axisTicks(view.bottom, view.top, view.heightPx, 'pi', 40)];
    });
  }
  context.diagnostic(robustness.summary());
  assertOnlyKnownFaults(robustness.failures);
  assert.ok(robustness.fewestCalls() >= 0.99 * CASE_COUNT, `a part was called only ${robustness.fewestCalls()} times`);
});

test('property 4: areas never throw, hang or give an infinite number (200 of the 2,000)', (context) => {
  const robustness = new Robustness();
  for (const one of corpus().filter((each) => each.index % 20 === 4 || each.index % 20 === 5)) {
    const curve = expanded(one);
    if (curve === null) continue;
    const { parameters } = one;
    const [first = 0, second = 0] = one.points.slice(one.index % 6);
    const { left, right } = VIEWS[(one.index / 20 | 0) % VIEWS.length] ?? { left: -10, right: 10 };
    const from = one.index % 3 === 0 ? left : first;
    const to = one.index % 3 === 0 ? right : second;
    robustness.call(one, 'areaUnderCurve', () => areaUnderCurve(curve, parameters, from, to));
    robustness.call(one, 'runningTotal', () => runningTotal(curve, parameters, from, to, 20));
    robustness.call(one, 'trapeziumRule', () => trapeziumRule(curve, parameters, from, to, 1 + ((one.index / 20 | 0) % 10)));
    if (one.index % 2 === 0) robustness.call(one, 'areaBetweenCurves', () => areaBetweenCurves(curve, one.definitions.g, parameters, from, to));
    else robustness.call(one, 'polarArea', () => polarArea(curve, parameters, from, to));
  }
  context.diagnostic(robustness.summary());
  assertOnlyKnownFaults(robustness.failures);
  assert.ok(robustness.fewestCalls() >= 98, `a part was called only ${robustness.fewestCalls()} times`);
});
