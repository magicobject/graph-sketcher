# WP2 Values: delivered

**Built:** `normaliseAngles`, `compile` and `compileInXAndY` in `src/core/evaluate.ts`. Extra tests in `test/unit/evaluate.test.ts`.

**What was hard:** the power rule. The exponent is checked for a variable first. Without one, a fraction written in the expression (`2/6`, `-2/3`) is cancelled down, so `(-8)^(1/3)` is -2 and `(-8)^(2/3)` is 4. With one, a negative base has no value.

**What the next builder should know**

- Every answer goes through one check: infinite becomes NaN. Nothing returns Infinity.
- `tan`, `sec` are NaN when |cos| is under 1e-12 or 4 x EPSILON x |angle|, if that is larger; `cot`, `cosec` the same with sin.
- Inverse secant, secant-hyperbolic, cosech and coth-hyperbolic are written so they keep accuracy near their ends and near 0; logs need a base above 0 and not 1.
- `cot^-1` is pi/2 at 0 (its own branch), so it is the one function that does not come out of a plain 1/x step.
- A `reference` node has no value here: expandReferences must remove it first.
- Degrees: only the six trig functions and their inverses change. Polar angles are radians whatever the setting, so the caller passes `'radians'`.
