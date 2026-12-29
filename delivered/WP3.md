# WP3 Differentiate: delivered

**Built:** `differentiate` and `simplify` in `src/core/differentiate.ts`; `expandReferences`, `restrictTo` and `substituteParameters` in `src/core/references.ts`. Extra tests are in `test/unit/differentiate.test.ts` and `test/unit/references.test.ts`.

**What was hard:** not filling gaps. A factor is cancelled only if something else still has no value wherever it is 0, judged one term at a time so that two terms cannot lean on each other. Tidying must not change which negative numbers have a power, and neither must putting in `f(-2)` or a slider value.

**What the next builder should know**

- A derivative over 2,000 parts is given up: a number that is NaN, tested with `isGivenUp`. **Do not read that as "no turning points".** `expandReferences` answers `too-big` when `f'` or `f''` is given up.
- For graphs and features, use `substituteParameters` before differentiating (spec 2.4). The formula shown to a student keeps the letters.
- A derivative may have values where the function has none. Draw it as spec 2.4 says, adding nought times `f`.
- The chain rule gives no value at some smooth points built from a corner: `cos|x|` at 0, or `f''` of `(x|x|)^3` at 0. Spec 2.5 takes the slope from the two sides there.
- Where an inner value should be 0 but rounds to about 1e-16 (`|sin x|` at pi), a corner gets a gradient. Find corners from the trouble spots, not from NaN.
- `simplify` regroups sums and products, which can move a value by rounding. Where a denominator is exactly 0 only by cancelling inside brackets, such as `|x - 1| + (x - 1)` left of 1, the tidied form can give a huge value instead of none. Draw curves from the expression as typed, not from a tidied one.
