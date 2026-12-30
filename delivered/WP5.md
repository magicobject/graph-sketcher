# WP5 Key features: delivered

**Built:** `findFeatures` and `findIntersections` (`src/core/analyse.ts`), `findTroubleSpots` and `stretchesWithValues` (`trouble-spots.ts`) and `findZeros` (`find-zeros.ts`). Helpers: `trouble-spots-suspects.ts` lists what could cause a gap, `-reading.ts` works out a value with its rounding error, `-limit.ts` says what the curve does as it comes up to a point, and `-survey.ts` puts these together. `find-zeros-scan.ts` is the search, `find-zeros-levels.ts` gives it the curve and its derivatives, and `analyse-ends.ts` finds end asymptotes. Extra tests are in `test/unit/features.test.ts`.

**What was hard:** telling rounding from the truth. Every value used in a decision carries its own error, and a feature the error could have made is left out. Far out, powers of 10 all fall at the same point of a wave in degrees, so distances must not go up in tens.

**Where it differs from spec 2.5, and why**

- An asymptote is tested by whether the curve keeps growing all the way in, on the points looked at and between them, not at four fixed distances, which would give `5 - x^(1/9)` one.
- Rounding is judged from worked-out errors, not from 1e-9 of the largest number, and zeros are not merged by the width of the range, which would join real roots on zooming out.

**What the next builder should know**

- `findTroubleSpots` returns `{ spots, isComplete }`, `findZeros` `{ zeros, isComplete }` and `findIntersections` `{ points, isComplete }`. When `isComplete` is false some may be missing, so never show the list as all of them. It is false for a curve that wiggles too fast to follow, a derivative too long to work out, a range that goes beyond 1e15, and a curve that still names another.
- `tooMany` also holds a kind that could not be searched for fully. If the breaks of a curve could not be found at all, as for `1/sin(e^x)` from -3 to 10, that is corners, holes and vertical asymptotes, because there is no telling which it has.
- If one end of a curve cannot be judged, neither end is shown and `end-asymptote` goes in `tooMany`. Examples are `2 + 1/ln x`, `x + sin x/x`, and a curve whose numbers get too large to hold soon after its last pole, such as `e^x/(1 + e^x) + 1/(x - 517)`.
- A break with nothing to say about it, such as `sin(1/x)` at 0, is a `jump`. A place with no curve on either side is not reported.
- A curve that runs along the axis for a while, such as `|x| - x`, has no root there.
- A finite number divided by one too large to hold is read as 0, with an error as large as the answer could be. Near x = 709 the bottom of `e^x/(20e^x + 1)` is too large to hold and the top is not, so an error of 0 there hid the asymptote y = 0.05.
- **Limits.** Multiplied-out polynomials with ordinary roots are right: the reviewer tried 13,708 of degree 2 to 8 and found no real error. When the roots are close together (0.05 apart or closer) and repeated two or three times, one can be lost, shown as a touch, or placed only to a few figures, and nothing says so. `1/ln|x|` has a hole at 0 that is not shown, because the curve gets there too slowly. `x^x` has a y-intercept of 1, because `evaluate.ts` takes `0^0` as 1.
- An ordinary curve takes about 5 ms, one with breaks for ever such as `tan x` about 100 ms, and a hostile line up to 0.8 seconds. The slowest found, `tan(` 38 deep, took 1.3 to 1.5 seconds on a busy machine.
