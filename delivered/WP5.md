# WP5 Key features: delivered

**Built:** `findFeatures` and `findIntersections` (`src/core/analyse.ts`), `findTroubleSpots` and `stretchesWithValues` (`trouble-spots.ts`) and `findZeros` (`find-zeros.ts`). Helpers: `trouble-spots-suspects.ts` lists what could cause a gap, `-reading.ts` works out a value with its rounding error, `-limit.ts` says what the curve does as it comes up to a point, and `-survey.ts` puts these together. `find-zeros-scan.ts` is the search, `find-zeros-levels.ts` gives it the curve and its derivatives, and `analyse-ends.ts` finds end asymptotes. Extra tests are in `test/unit/features.test.ts`.

**What was hard:** telling rounding from the truth. Every value used in a decision carries its own error, and a feature the error could have made is left out. Far out, powers of 10 all fall at the same point of a wave in degrees, so distances must not go up in tens.

**Where it differs from spec 2.5, and why**

- An asymptote is tested by doubling the number of zeros in the distance, not at four fixed distances, which would give `5 - x^(1/9)` one.
- Rounding is judged from worked-out errors, not from 1e-9 of the largest number, and zeros are not merged by the width of the range, which would join real roots on zooming out.

**What the next builder should know**

- `tooMany` also holds a kind that could not be searched for fully: a curve that wiggles too fast to follow, or a derivative that was given up.
- A break with nothing to say about it, such as `sin(1/x)` at 0, is a `jump`. A place with no curve on either side is not reported.
- A curve that runs along the axis for a while, such as `|x| - x`, has no root there.
- **Limits.** Expanded polynomials of degree 6 or more with repeated roots close together can lose a root or a hole, or place it only to a few figures. The asymptote y = 0 of `1/ln x` is missed, because it settles too slowly. `x^x` has a y-intercept of 1, because `evaluate.ts` takes `0^0` as 1.
- An ordinary curve takes about 5 ms, and the worst line found about 1 second.
