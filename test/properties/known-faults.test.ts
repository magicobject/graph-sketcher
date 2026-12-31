// The faults the property tests have found in the app and that are not fixed yet. Kept here in sight, not skipped.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFeatures } from '../../src/core/analyse.ts';
import { simplify } from '../../src/core/differentiate.ts';
import { compile } from '../../src/core/evaluate.ts';
import { parseStatement } from '../../src/core/parse.ts';
import { expandReferences } from '../../src/core/references.ts';
import type { Expr } from '../../src/core/types.ts';
import { KNOWN_FAULTS, oscillatesWithoutEnd, type KnownFault } from './known-faults.ts';

/** A minimum of exactly 0 that the curve only ever gets close to: there is no true zero of sin(...) a computer can hold. */
const HOLE_HEIGHT = 1e-12;

function hasSymptom(curve: Expr, symptom: KnownFault['symptom']): boolean {
  const { features } = findFeatures(curve, {}, { from: -10, to: 10, includesFrom: true, includesTo: true });
  switch (symptom) {
    case 'feature-with-no-height':
      return features.some((feature) => (feature.kind === 'turning-point' || feature.kind === 'inflection') && Number.isNaN(feature.y));
    case 'minimum-at-a-hole': {
      // These curves are |s| / root(1 + s^2) with a hole wherever s is 0, so a height that small is at a hole.
      const f = compile(curve, 'x', {});
      return features.some((feature) => feature.kind === 'turning-point' && feature.nature === 'minimum' && f(feature.x) < HOLE_HEIGHT);
    }
    case 'root-that-is-not-zero': {
      const f = compile(curve, 'x', {});
      return features.some((feature) => feature.kind === 'root' && Math.abs(f(feature.x)) > 0.5);
    }
    case 'gap-filled-beside-a-constant': {
      const atZero = (expr: Expr): number => {
        const expansion = expandReferences(expr, { f: { kind: 'number', value: 3 } });
        assert.ok(expansion.ok, 'f should go in');
        return compile(expansion.expr, 'x', {})(0);
      };
      return Number.isNaN(atZero(curve)) && !Number.isNaN(atZero(simplify(curve)));
    }
    default: {
      const unreachable: never = symptom;
      return unreachable;
    }
  }
}

test('there are 12 known faulty inputs and 1 known kind of fault in the app, and each input still happens', () => {
  assert.equal(KNOWN_FAULTS.length, 12);
  for (const { typed, symptom } of KNOWN_FAULTS) {
    const result = parseStatement(typed);
    assert.ok(result.ok && result.statement.kind === 'cartesian', `${typed} should be understood`);
    assert.ok(hasSymptom(result.statement.body, symptom), `${typed} no longer has this fault: take it out of known-faults.ts`);
  }
});

test('the known kind is narrow: only curves that oscillate without end', () => {
  const isOfTheKind = (typed: string): boolean => {
    const result = parseStatement(typed);
    assert.ok(result.ok && result.statement.kind === 'cartesian', `${typed} should be understood`);
    return oscillatesWithoutEnd(result.statement.body);
  };
  for (const typed of ['sin(ln x)', 'ln(cosec(log_5 x))', 'tan(tanh^-1 x)']) assert.ok(isOfTheKind(typed), typed);
  for (const typed of ['x^2', 'sin x', 'ln x', 'ln(sin x)', 'sin x + ln x', 'sin(1/x)', 'e^(sin x) log x']) assert.ok(!isOfTheKind(typed), typed);
});
