# WP8 Transform and inverse: delivered

**Built:** `applySteps`, `movePoint` and `describeStep` in `src/core/transform.ts`; `oneToOnePieces`, `valuesOnStretch` and `findInverseFormula` in `src/core/inverse.ts`, with `inverse-stretches.ts` (where the curve rises, falls or is level), `inverse-edge-heights.ts` (the exact height at an edge such as √5), `inverse-formula.ts` (the formulas worth checking, and the machine) and `inverse-fractions.ts` (sums in exact fractions, so that no rounding shows in a formula). `exact-number.ts` decides how a number is written: exact, a short decimal, or 3 figures with ≈ in words. `substituteForX` is now exported from `references.ts`. Extra tests are in `test/unit/transform.test.ts` and `test/unit/inverse.test.ts`.

**What was hard:** being sure. A formula is checked at dozens of places on every part of its stretch, so one that is right on only one side of an asymptote is refused. Close to where a curve is level, rounding in y alone moves x, and the check allows for exactly that much.

**What the next builder should know**

- `oneToOnePieces` gives `{ pieces, isOneToOne, isComplete }`. When `isComplete` is false (`sin(1000x)`) nothing is known: do not tell a student it is flat or has no inverse. `isOneToOne` is false for a flat part, even with one piece, and for a curve with no values on the range.
- `valuesOnStretch` gives a list of intervals, lowest first, with more than one where the values have a gap (`1/x` across 0). The list is empty when the values cannot be told.
- A value the curve is only getting close to (tanh at 100) is never marked as included. Where it has settled on an end asymptote by an end of the range, that end of the values is the height of the asymptote. A stretch that is all within 1e-9 of the asymptote, or crosses it, keeps its own values.
- Wherever a curve may break, its own height is read as at the true place, not at the nearest number a computer can hold: the input of a root, power or inverse function that is at the end of its domain, to within rounding, is put exactly there. If the reading then has a value, that is the height and it is taken. If not, as for ln 0, 1/0 and coth 0, or if its error is large beside the heights nearby, the height is the one the curve comes to and it is not taken.
- A height that is only crept towards (`1/ln x` near 0) is not known well enough to give: values are empty and `isComplete` is false.
- `applySteps` and `findInverseFormula` return the tree as typed: put it through `normaliseAngles` before calculating, and pass slider values to `compile`.
- A formula keeps slider letters when x is written once. The (ax + b)/(cx + d) and quadratic forms are written with the sliders' values, and are not given if one of their numbers is neither exact nor a short decimal.
- `movePoint` treats a y within 1e-12 of 0 as a root for the reciprocal.

**Known limits**

- Inverses where x is written twice, and formulas far out, are listed in `docs/later.md`.
- Turns are tried from -2 to 2 (spec 2.9), so `tan x` or `sin x` further out than that has no formula.
- `x + 0^(x^2)` has one odd value at 0 that nothing looks for (WP5 finds no trouble spot there), so it is wrongly called one-to-one.
- A flat stretch that is only flat to rounding, such as `2 + e^-x` far to the right, is left out as if it were flat, and can make `isOneToOne` false.
