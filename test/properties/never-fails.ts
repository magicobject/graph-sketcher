// Property 4, shared: call a part of core and see that it neither throws, takes for ever, nor gives a coordinate that
// is infinite or not a number. A call that never returns would stop the whole run, which is also a failure.
import type { Viewport } from '../../src/core/types.ts';
import { describeFailure, show, type Failure } from './support.ts';
import type { Case } from './generator.ts';

/** delivered/WP5.md: the slowest hostile line takes about 1.5 seconds on a busy machine. This is well beyond that. */
const HANG_MS = 5000;

/** Ordinary, narrow, wide and far from 0, in turn. */
export const VIEWS: readonly Viewport[] = [
  { left: -10, right: 10, bottom: -8, top: 8, widthPx: 800, heightPx: 640 },
  { left: -7, right: 7, bottom: -7, top: 7, widthPx: 390, heightPx: 390 },
  { left: 0.999, right: 1.001, bottom: -0.001, top: 0.001, widthPx: 800, heightPx: 640 },
  { left: -1000, right: 1000, bottom: -1000000, top: 1000000, widthPx: 1200, heightPx: 700 },
  { left: 99990, right: 100010, bottom: -5, top: 5, widthPx: 390, heightPx: 676 },
];

export const viewFor = (index: number): Viewport => VIEWS[index % VIEWS.length] ?? { left: -10, right: 10, bottom: -8, top: 8, widthPx: 800, heightPx: 640 };

export const rangeFor = (index: number) => {
  const { left, right } = viewFor(index);
  return { from: left, to: right, includesFrom: true, includesTo: true };
};

/** The first number found that cannot be a coordinate. The ends of an interval may be infinite (types.ts). */
function badNumberIn(value: unknown, path: string): string | null {
  if (typeof value === 'number') return Number.isFinite(value) ? null : `${path} = ${value}`;
  if (typeof value !== 'object' || value === null) return null;
  const isInterval = 'includesFrom' in value;
  for (const [key, part] of Object.entries(value)) {
    if (isInterval && (key === 'from' || key === 'to') && typeof part === 'number' && !Number.isNaN(part)) continue;
    const found = badNumberIn(part, `${path}.${key}`);
    if (found !== null) return found;
  }
  return null;
}

export class Robustness {
  readonly failures: Failure[] = [];
  readonly calls = new Map<string, number>();
  slowest = { ms: 0, what: '' };

  call(one: Case, name: string, run: () => unknown): void {
    this.calls.set(name, (this.calls.get(name) ?? 0) + 1);
    const fail = (what: string): void => {
      this.failures.push({ input: show(one.expr), message: describeFailure(one, `${name} ${what}`) });
    };
    const started = performance.now();
    let result: unknown;
    try {
      result = run();
    } catch (error) {
      fail(`threw ${String(error)}`);
      return;
    }
    const ms = performance.now() - started;
    if (ms > this.slowest.ms) this.slowest = { ms, what: `${name} on case ${one.index}` };
    if (ms > HANG_MS) fail(`took ${Math.round(ms)} ms`);
    const bad = badNumberIn(result, 'result');
    if (bad !== null) fail(`gave ${bad}`);
  }

  summary(): string {
    const counts = [...this.calls].map(([name, count]) => `${name} ${count}`).join(', ');
    return `${counts}; slowest ${Math.round(this.slowest.ms)} ms (${this.slowest.what})`;
  }

  fewestCalls(): number {
    return Math.min(...this.calls.values());
  }
}
