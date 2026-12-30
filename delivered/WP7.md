# WP7 Areas: delivered

**Built:** `areaUnderCurve`, `areaBetweenCurves`, `runningTotal`, `polarArea` and `trapeziumRule` in `src/core/integrate.ts`. `integrate-parts.ts` integrates a curve once it has been checked and cut up, `integrate-heights.ts` finds the heights for the trapezium rule, and `integrate-quadrature.ts` is the adaptive Gauss-Kronrod rule. Extra tests are in `test/unit/integrate.test.ts`.

**What was hard:** not trusting an error estimate that has seen nothing. A step, a narrow peak or a fast decay between the points looked at gives a confident wrong number, so points crowd towards every end of a part and every turning point and inflection.

**How it differs from the spec**

- The trouble spots and roots come from `surveyOf` and `scanForZeros`, as the labelled features do, not from the public `findZeros`. That one finds no root of `x^3` from -1 to 2, and calls `(x^2 - 1)/(x - 1)` incomplete.
- A gradient too long to work out is refused as `not-accurate-enough`.
- `polarArea` is never negative, whichever way the limits run.
- Each range is also looked at in 64 equal steps, for peaks that have no turning point or inflection.

**What the next builder should know**

- A region's edges are where the curve crosses or breaks. Where it runs along the axis there is no region, and `regions` is empty for `y = 0` or two identical curves.
- `runningTotal` gives `pointCount` points from `from` to `to`, and null for fewer than 2.
- `trapeziumRule` takes a height from `approachOf` when the curve has none at a strip edge, or rounding has spoiled it (`integrate-heights.ts`). The error bound of the reading decides which.
- A rough guide to speed: 2 to 5 ms for an ordinary curve, 3 to 10 ms between two, 16 ms for `cos(25x)` over 10, about 0.1 s for `|sin x|` over 200.

**Known limits**

- The trapezium rule gives nothing where a height at an edge cannot be known to about 1e-7: a curve that comes to it very slowly (`x^0.1 ln x`, `x^0.5 ln x` or `1/ln x` at 0), or a very weak power of a rounded number (`(4 - x^2)^0.1` at 2). Cube to fifth roots are fine.

- **A very narrow peak can be left out of the total, with nothing said.** Measured on gaussians and `h/(1 + k(x - c)^2)` of height 1 to 100 on constants, lines, `2 + sin x` and powers of x, over ranges of 10 to 1,000:
  - widths from 1/10 to 1/5,000 of the range: none missed in 22,000 (18,000 of them to 1/1,000);
  - width 1/10,000: gaussians only. About 1 in 20 was missed on a bending background such as `x^2`, and 1 in 100 on mixed backgrounds. The whole peak is lost, which was at most 0.4% of the total.
- Areas that rounding has spoiled are refused, for example `(x + 100000)^2 - 200000x - 10000000000`.
- Two identical curves with very large values, such as `e^x` and `e^x` up to 30, are refused rather than given 0.
