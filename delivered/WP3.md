# WP3 Differentiate: delivered

**Built:** `differentiate` and `simplify` in `src/core/differentiate.ts`; `expandReferences` and `restrictTo` in `src/core/references.ts`. Extra tests are in `test/unit/differentiate.test.ts` and `test/unit/references.test.ts`.

**What was hard:** not filling gaps. Tidying must not change which negative numbers have a power (`x^((1+1)/3)`), and putting a number into `x^x` must not give `f(-2)` a value.

**What the next builder should know**

- A derivative over 20,000 parts is "given up": a number that is NaN, tested with `isGivenUp`. It has no value anywhere. **Do not read that as "no turning points".** Only deep nesting gets there. `expandReferences` answers `too-big` when `f'` or `f''` is given up.
- `compile` evaluates a shared inner expression once for each time it appears. A second derivative near the limit (thirty nested sines) takes about 6 ms a value.
- A derivative may have values where the function has none. Draw it as spec 2.4 says, adding nought times `f`.
- `simplify` cancels numbers only: `x/x` stays, including inside the derivative of `x^x`. Products are not gathered into powers (`sec x sec x` stays as two factors): WP4 may want that where no gap is filled.
- The chain rule gives no value at a few points where a gradient does exist: `x|x|` at 0, `(x^3)^(4/3)` at 0, and `f''` of `x^a` at 0 when the slider `a` is exactly 1.
- Where an inner value should be 0 but rounds to about 1e-16 (`|sin x|` at pi), a corner gets a gradient. Find corners from the trouble spots, not from NaN.
