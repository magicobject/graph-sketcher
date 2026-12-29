# Test plan

The question at every level: **could a student be shown something wrong?**

## 1. Where the right answers come from

`fixtures/generate.py` works out values, gradients, areas and exact forms with SymPy (exact algebra). It checks the gradients and areas again with mpmath (30-digit numbers) and stops if they disagree. The features, transformations and inverses in the acceptance tests were worked out by hand, checked by a reviewer, and the features and inverses checked again by computer (`fixtures/check_by_hand.py`).

The app's own output is **never** copied into a test as the expected answer.

## 2. Levels

| Level | What | Where | When |
|---|---|---|---|
| Rules | No names, no network, no code from text, mark scheme unchanged, no stubs in finished packages | `test/meta` | always |
| Acceptance | One file per package, 1 to 11, written before the code | `test/acceptance` | always; skipped until delivered |
| Unit | The builder's own | `test/unit` | always |
| Properties | True for any input (section 3) | `test/properties` | always, with a fixed seed; nightly with a new one |
| Browser | One test per numbered criterion in specs 3 and 4 | `test/browser` | every pull request |
| Pictures | 12 graphs compared with approved images | `test/browser/pictures` | every pull request |
| People | Section 5 | by hand | before each release |

`node --test` for the first four, Playwright and axe-core for the rest. Browser tests run at desktop, Pixel 7 and iPhone 14 sizes in Chromium; the drag and keypad tests run on Firefox and WebKit too.

## 3. Properties

A generator makes 2,000 random expressions, up to 5 deep, from the whole language. For each, at 20 points:

1. Writing it out and typing it back gives the same function.
2. `simplify` changes no value and fills no gap.
3. The derivative agrees with a numerical one, to 1e-5, wherever both settle.
4. No function in core throws, hangs, or returns an infinite coordinate.
5. Every root reported gives f close to 0, and every turning point has a gradient close to 0, compared with the size of f nearby.
6. Areas add up: a to b plus b to c is a to c. Integral = above - below.
7. A formula for the inverse undoes the function.
8. A step followed by its opposite gives the original curve.
9. Any random text, and any random link, is dealt with without throwing, in under 50 milliseconds.

## 4. Browser tests

Named after the criterion they check: `A3 four numbers always shown together`. They find things by role and name, as a screen reader would, never by class. These names are fixed, so tests and interface can be written at the same time:

| Thing | Role and name |
|---|---|
| Entry box | textbox "Equation" |
| Curve list | list "Curves"; each has buttons "Select ...", "Remove ..." |
| Tools | tablist "Tools"; tabs Explore, Transform, Inverse, Gradient, Area |
| The graph | group "Graph", with an img whose name is the text version |
| Handles | slider "Left limit", "Right limit", "Point on the curve", "Second point" |
| Area results | group "Results", with terms starting "Area above", "Area below", "Integral", "Total area" |
| Facts table | table "Key features" |
| Other buttons | "Zoom in", "Zoom out", "Fit", "Undo", "Redo", "Share", "Add a curve", "Menu", "Panel size", "Done"; switches "Sketch style" and "Running total" |
| Announcements | status |

Journeys that must pass on both desktop and phone. Release 1 needs 1, 9, 10, the first half of 6, and typing `y = mx + c` on the phone keypad and moving both sliders. Release 2 needs all of them:

1. Type `x^2 - 4`, read off the roots and the minimum, turn on sketch style.
2. `sin x` from 0 to 2π: above 2, below 2, integral 0, total area 4.
3. Drag `x^2` right by 3 and up by 2. The equation is `y = (x - 3)^2 + 2`, and the words are right.
4. Inverse of `x^2`: not a function; choose x ≥ 0; the formula is √x.
5. Gradient of `x^3 - 3x`: the trail matches `3x^2 - 3`.
6. `r = 1 + 2cos θ`: the inner loop is dashed; its area is right.
7. `1/x` with limits either side of 0: no number is shown, and the reason is.
8. All of journey 2 by keyboard alone.
9. Copy the address, open it in a new window: the same graph.
10. Open a hostile link: nothing breaks, nothing runs.

Also: every page is served with the course site's security header, and a test fails if the console has any error or the page makes any request to another address.

## 5. People

- A maths check of 40 graphs, by someone other than the builder, against a trusted plotter and by hand. Ten are chosen to be awkward: `tan x`, `1/(x - 1)^2`, `x/x`, `sin(1/x)`, `ln|x|`, `x^x`, `√(x^2 - 4)`, `e^(-x^2)`, `|x^2 - 4|`, `r = sin 3θ`.
- A UX review with real screenshots, before the interface is built (on the mock-ups) and after.
- A real phone in a real hand: drag, pinch, keypad.
- If the owner can arrange it, a few students at each level, with one task each and no help. Nothing may say the app was tested with students unless it was.

## 6. A release is ready when

Every package in it is delivered, nothing in it is skipped, all the journeys pass, the maths check has no open mistakes, and the UX review has no open "must fix".
