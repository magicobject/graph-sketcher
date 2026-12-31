# Spec 1: what a student can type

Contract: `parseStatement` in `src/core/parse.ts`. Tests: `wp01-parse.test.ts`.

The aim: **type it the way you would write it.** The meaning is always shown back as properly set-out maths.

## 1.1 Kinds of line

| Typed | Meaning |
|---|---|
| `x^2 - 4`, `y = x^2 - 4`, `f(x) = x^2 - 4` | A curve. `f` and `g` can be used in later lines. |
| `y = f(x + 2)`, `y = f'(x)`, `y = f''(x)` | A curve built from another |
| `x = 3`, `x = y^2` | x given in terms of y |
| `r = 1 + cos θ` (or `theta`) | Polar curve. A bare expression containing θ is also polar. |
| `θ = π/3` | Half-line from the pole |
| `(cos t, sin t)` | Parametric curve |
| `(2, 3)` | A point |
| `x^2 + y^2 = 25`, `x + y = 4` | Any other equation in x and y |
| `y > 2x + 1`, `x + y <= 4`, `x ≥ 2` | A region |

A domain can follow the word `for`: `y = x^2 for 0 <= x < 3`, `y = x^2 for x > 1`, `r = θ for 0 <= θ <= 4π`. Its ends are read by `constantValue`, in the same file: any expression with no letters but π and e. The parser works these out itself and does not use `evaluate.ts`, which is built later. It uses the curve's own variable (y for "x in terms of y").

Rules for deciding, in this order: brackets with a comma at the top level (parametric if it contains t, otherwise a point); an inequality sign (region); `f(x) =` or `g(x) =`; `y =` with only x on the right (cartesian); `x =` with only y on the right, or a constant (sideways); `r =` with only θ; `θ =` a constant; any other `=` (implicit, in x and y only); no `=` at all: only θ is polar, no y is cartesian, and y present is `missing-equals`.

## 1.2 Letters and numbers

- Capitals and small letters mean the same. Spaces only separate.
- Numbers: `3`, `3.5`, `.5`. Constants: `π` or `pi`, `e`.
- Sliders: `a b c d h k m n p q`. A slider with no value set is 1.
- A run of letters is split into known names, always taking the longest name that fits: `xsin` is x then sin. If any part of the run is not a known name, the whole run is `unknown-word`.
- `mixed-variables` marks the first letter that does not belong: `t` in `y = x + t`.
- Also understood: `×` and `·`, `÷`, `−` and `–`, `²`, `³`, `√`, `∛`, `≤`, `≥`, `θ`. The curly and prime marks `’` and `′` mean the same as `'`, and `″` and `"` the same as `''`, because phone keyboards type them. Every superscript digit and the superscript minus work as powers, so `x⁴`, `x⁻¹` and `sin⁻¹ x` are read. `[` and `]` mean the same as `(` and `)`. `=>` and `=<` mean `≥` and `≤`.
- A plus sign in front of a value is allowed and ignored: `y = +3x`, `x^+2`.
- Two numbers with only a space between them are refused (`unsupported-form`), because `1 000` would otherwise be 0.

## 1.3 Functions

`sin cos tan sec cosec cot`, `sinh cosh tanh sech cosech coth`, and the inverse of each; `ln`, `log` (base 10), `log_2`, `log_a`, `sqrt`, `cbrt`, `abs`, and `exp(x)` for `e^x`.

- Inverses: `sin^-1 x`, `arcsin x`, `asin x`; `sinh^-1 x`, `arsinh x`, `arcsinh x`, `asinh x`; and so on. `csc`, `csch` and `arccsc` are accepted for `cosec`, `cosech` and `cosec^-1`.
- `sin^2 x` is `(sin x)^2`. Only `^-1` means inverse; `sin^-2 x` is `(sin x)^-2`.
- `log_2 x`: the base is the one number, letter or bracket after the underscore.
- Ranges of the less usual inverses: `sec^-1` 0 to π without π/2; `cosec^-1` -π/2 to π/2 without 0; `cot^-1` between 0 and π; `cosh^-1` and `sech^-1` not negative.

## 1.4 Order of working

From tightest to loosest:

1. Brackets, `|...|`, function with its bracket.
2. Powers, from right to left: `2^3^x` is `2^(3^x)`. After `^` comes one number, letter, bracket, modulus or function, with any minus sign: `e^-x`, but `e^2x` is `(e^2)x`.
3. A minus sign in front: `-x^2` is `-(x^2)`.
4. Multiplying and dividing, left to right. **Side by side is ordinary multiplying**, so `1/2x` is `(1/2)x`. The calculator in the courses does the same.
5. Adding and subtracting, left to right.

**A function without a bracket** takes: an optional minus sign, then numbers, constants, letters, powers and roots multiplied side by side. It stops at `+ - × * ÷ / ) | , =`, at another function name, or at the end. It also stops at a bracket if it already has a variable or slider in it. A modulus counts as a bracket, so `ln|x|` is `ln(|x|)`. When another function comes first, with nothing before it but an optional minus sign, that function and what it takes are the whole of the argument: `ln sin x` is `ln(sin x)`, and `sin x cos x` is still `sin(x) cos(x)`. `f` and `g` count as functions here: `ln f(x)` is `ln(f(x))`. With a number before the second function it still stops, because `sin 60 cos x` must be `sin(60) cos(x)`; 1.5 makes an offer. So:

| Typed | Means |
|---|---|
| `sin 2x + 1` | `sin(2x) + 1` |
| `sin x cos x` | `sin(x) cos(x)` |
| `sin x^2` | `sin(x^2)` |
| `sin x(x + 1)` | `sin(x) × (x + 1)` |
| `sin 2(x + 30)` | `sin(2(x + 30))` |
| `sin x/2` | `sin(x)/2` |

`√` and `sqrt` without a bracket take an optional sign, then only the next number, letter, power, bracket, modulus or function: `√-x` is `√(-x)`, `sqrt 2x` is `(√2)x`, and `√sin x` is `√(sin x)`.

`|`: inside an open modulus, straight after a value, it may close or open. Otherwise it opens. Of the ways the line can be read, take the best by these rules, in order:

1. Every modulus is closed by a bar that was typed.
2. No modulus that comes straight after a value starts with `+` or `-`.
3. No modulus is without a letter inside it.
4. The earliest bar that could do either closes.

So `|x||x + 1|` is two moduli multiplied, `|3|x` is `|3| × x`, `|2|x| - 3|` is `|(2|x|) - 3|`, and `|a|x| - b|` is `|(a|x|) - b|`. With more than 8 bars in the line, a bar straight after a value always closes, so the work stays small.

**Brackets and moduli left open are closed at the end**, so the graph appears while the student is still typing.

The tree is exactly what was typed. No tidying: `2*x` and `2x` give the same tree, `(x)` gives the same tree as `x`, `-3` is `negate(3)`, and `1/2x` is multiply(divide(1, 2), x).

## 1.5 Did you mean

Offered when the reading is correct but probably not what was wanted. `reads` is the true meaning of the whole product the pattern sits in, with brackets that show it, so `1/e^2x` reads `(1/e^2)x`; `replacement` is what a tap puts in the box, and it changes only that part of the line. The new bracket takes in every number, constant and letter that follows side by side, with their powers: `e^2πx` offers `e^(2πx)`, and `1/2x^2` offers `1/(2x^2)`. The exception is a power of 1 or -1 then `/`: only the fraction goes in the bracket, so `x^1/2x` offers `x^(1/2)x`.

| Pattern | Example | Offer |
|---|---|---|
| Number divided by a number then side by side with a letter, no brackets, and not inside a function's argument | `1/2x` | `1/(2x)` |
| Number or slider power (with or without a minus sign) of a constant, number or slider, side by side with a letter | `e^2x`, `e^-2x`, `e^kx` | `e^(2x)`, `e^(-2x)`, `e^(kx)` |
| Power of exactly 1 or -1 then `/` and a number | `x^1/2`, `x^-1/2` | `x^(1/2)`, `x^(-1/2)` |
| Function without a bracket, then `/` and a number | `sin x/2` | `sin(x/2)` |
| Function without a bracket whose argument has no letter, then `/` and a value with a letter: a letter, power, root, bracket, modulus or function, or a number times one of these | `ln 1/x`, `sin 1/2x`, `ln 1/√x`, `ln 1/sin x` | `ln(1/x)`, `sin(1/2x)`, `ln(1/√x)`, `ln(1/sin x)` |
| Function without a bracket whose argument has no letter, then straight away another function | `ln 2sin x` | `ln(2sin x)` |
| `asin`, `acos`, `atan` and their `h` forms, with a slider in the bracket | `asin(bx + c)` | `a sin(bx + c)` |
| `sqrt` or `√` without a bracket on a number, side by side with a letter | `sqrt 2x` | `sqrt(2x)` |
| `x`, `y`, `t`, `r`, `θ` or the closing round bracket of a bracket with a letter in it, then a whole number from 2 to 99 with no space or sign between, and not itself in a power | `x2 + 3`, `3x2`, `(x + 1)2` | `x^2`, `3x^2`, `(x + 1)^2` |

Nothing is offered for anything else. At most one per pattern, left to right.

## 1.6 Mistakes

Never throws, never crashes, however long or deeply nested the text. Over 200 characters is `too-long`. Nesting deeper than 60 is refused as `too-long` as well; exactly 60 is allowed. Range is the characters at fault (start included, end not).

| Code | Message to the student |
|---|---|
| `empty` | Type an equation, such as y = x^2 - 4. |
| `missing-value` | Something is missing here. |
| `unknown-word` | I don't know the word "blob". |
| `unknown-symbol` | I don't know the symbol "&". |
| `extra-bracket` | This bracket has no partner. |
| `two-equals` | There are two equals signs. Use one. |
| `missing-equals` | This has x and y but no equals sign. |
| `mixed-variables` | I can't mix t with x. Use x and y, or t, or r and θ. |
| `bad-domain` | This range is empty or I can't read it. Try 0 <= x < 3. |
| `too-long` | This is too long for me. |
| `unsupported-form` | One of the messages below. |

`mixed-variables` names only letters that are really in the line. When both letters belong to one family, or the line has only one kind of letter, it uses the message for that case below.

`bad-domain` says "I can only limit y = ..., x = ..., r = ... and (..., ...) curves." after a kind of line that cannot have a range, and "Use numbers here, not letters." when an end contains a letter.

**`unsupported-form`** is for lines whose meaning is clear but that cannot be typed that way. Silently reading them as something else would be worse. The range covers the part named.

| Typed | Message |
|---|---|
| `h(x) = ...`, or any slider letter then `(x) =` | Only f and g can be functions here. Try f(x) = ... |
| `f'(x) = ...`, `f(2) = ...`, `f(x + 1) = ...` | On the left, f can only be f(x). Try f(x) = ... |
| `dy/dx`, `d/dx` or `d^2y/dx^2`, anywhere in a line | I can't draw from dy/dx. Type y = ..., then use the Gradient tool. |
| `f(x) = ...` with a letter other than x on the right, such as `f(x) = y` | After f(x) = use only x. |
| `fg(x)`, `gf(x)`, `ff(x)` | Write fg(x) as f(g(x)). (With the letters typed.) |
| `f²(x)` | Write f²(x) as f(f(x)). |
| `f^3(x)`, `f^-2(x)` and any other power of f | I can't read this power of f. Write f(f(x)) for f twice. |
| `f^-1(x)` | To see the inverse of f, use the Inverse tool. |
| `r^2 = ...`, `r < 2`, `θ = r`: any use of r other than `r =` alone on the left | Write polar curves as r = ..., such as r = sqrt(cos 2θ). |
| `t^2` and other lines in t alone | Write curves in t as a pair, such as (cos t, sin t). |
| `x = cos t, y = sin t` | Write it as a pair: (cos t, sin t). |
| `(x, x^2)`: x or y in a pair | A pair needs numbers, or t. Try (2, 3) or (t, t^2). |
| `y = x^2, x > 1`, `1 < x < 3`, `y = 2x < 3` | There are two signs here. To limit a curve, write y = x^2 for 1 < x < 3. |
| `a = 3` | Use the slider to set a. |
| `2 = 3` | There is no x or y here to draw. |
| `1 000x`, `2 3` | Take out the space, or put × between the numbers. |

`two-equals` is only for two equals signs.

Three more come from `expandReferences`, not the parser: `not-defined`, "You haven't said what g is yet. Add a line g(x) = ..."; `circular`, "f is defined using itself."; `too-big`, "This is too long for me."

While the student is typing, a mistake is shown only after a pause of 0.8 seconds, and the last good graph stays on screen.
