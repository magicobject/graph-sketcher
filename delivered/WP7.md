# WP7 Areas: delivered

**Built:** `areaUnderCurve`, `areaBetweenCurves`, `runningTotal`, `polarArea` and `trapeziumRule` in `src/core/integrate.ts`. `integrate-parts.ts` integrates a curve once it has been checked and cut up, and `integrate-quadrature.ts` is the adaptive Gauss-Kronrod rule. Extra tests are in `test/unit/integrate.test.ts`.

**What was hard:** not trusting an error estimate that has seen nothing. A step, a narrow peak or a fast decay between the points looked at gives a confident wrong number, so points crowd towards every end of a part and every turning point and inflection.

**How it differs from the spec**

- The trouble spots and roots come from `surveyOf` and `scanForZeros`, as the labelled features do, not from the public `findZeros`. That one finds no root of `x^3` from -1 to 2, and calls `(x^2 - 1)/(x - 1)` incomplete.
- "At most 2,000 parts" is read as 2,000 halvings for the whole range, on top of the pieces it starts with.
- "1e-7 of the answer" is judged against the integral of the size of the curve, so an integral that cancels to 0 is not refused. Rounding inside the curve counts towards the error.
- A crossing search that is incomplete, and a gradient too long to work out, are refused as `not-accurate-enough`.
- `polarArea` is never negative, whichever way the limits run.
- A verdict is `equal` within 1e-9 of the area, not of 1, so a tiny area is not called exact.

**What the next builder should know**

- A region's edges are where the curve crosses or breaks. Where it runs along the axis there is no region, and `regions` is empty for `y = 0` or two identical curves.
- `runningTotal` gives `pointCount` points from `from` to `to`, and null for fewer than 2.
- `trapeziumRule` is null if the edge of a strip falls on a hole.
- A rough guide to speed: 2 to 6 ms for an ordinary curve, 15 ms for `cos(25x)` over 10, about 0.1 s for `|sin x|` over 200.

**Known limits**

- A peak much narrower than the range, far from 0, can be missed by the search for turning points. Where the rest of the curve reads 0 it is refused. Where it stands on a background it is left out of the total.
- Areas that rounding has spoiled are refused, for example `(x + 100000)^2 - 200000x - 10000000000`.
- An area between two curves looks only at their difference. Two curves with the same asymptote, such as `1/x + 1` and `1/x`, are given an area across it.
