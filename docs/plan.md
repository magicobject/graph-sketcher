# Plan

## 1. What we are making

A graph app that teaches **sketching**, the skill the exams ask for. Free plotters are good at drawing curves. They are not built around what a student has to put on paper: where it crosses, where it turns, what it gets close to, what the transformation did, and why an integral came out as zero.

It is judged by one question: does a student play with it for longer than they had to?

### What makes it different

1. **Sketch style.** One switch removes the grid and scales and leaves the exam answer: the shape, with its key features labelled exactly (`(2, -1)`, `x = π/2`, `y = x + 1`).
2. **The graph is something you hold.** Drag the curve and watch the equation change. Drag a point along it and watch the gradient graph being drawn.
3. **Areas tell the truth.** Area above the axis and area below it are different colours and different patterns, with a running total. For `sin x` from 0 to 2π the student sees 2 above, 2 below, **integral 0, total area 4**, side by side.
4. **It says what it did, in exam words.** "Translation 3 units right and 2 units down."
5. **It is honest.** An exact value is shown only when it is one. An area across an asymptote is refused, with the reason.
6. **It can run backwards.** "Here is the graph. What is the equation?" (Release 3.)

## 2. Who it is for

| Level | Uses it for |
|---|---|
| GCSE | Straight lines, quadratics, cubics, reciprocals, `2^x`, sin, cos and tan in degrees, circles centred on the origin, regions, translations and reflections, inverse functions as a machine run backwards, gradient of a curve by a tangent, area under a graph by trapeziums |
| A-level | All of that, plus modulus, exponentials and logs, sec, cosec and cot, inverse trig, combined transformations, inverse functions and domains, parametric curves, gradient functions, stationary points and inflections, definite integrals, area between curves, the trapezium rule |
| Further | All of that, plus the six hyperbolic functions and their inverses, polar curves and their areas, rational functions with sloping asymptotes, conics, `|f(x)|`, `f(|x|)` and `1/f(x)` |

The **level** setting changes only the starting choices (degrees or radians, which keys and tools are shown first). Whatever the level, anything can be typed.

Boards differ on details, so the app describes the maths and never says "your exam requires".

## 3. Releases

Each release is worth using on its own.

| Release | A student can | Packages |
|---|---|---|
| **1. Draw and explore** | Draw any Cartesian, polar, parametric or implicit curve; see exact key features; sliders; zoom; sketch style; share a link; open it from a terminal | 1 to 12, 14, 15a |
| **2. Change and measure** | Transform, invert, gradient, area. Also regions, tangents and printing. This is the release that goes on the course site | 13, 15b, 16 |
| **3. Turn it round** | "Find the equation of this graph", "Sketch it first, then check", convergent improper integrals, dark colours, buttons on course pages that open the exact graph being taught | specified after release 2 is in use |

## 4. Phones: yes

Decision: the phone is a main target, not a cut-down version. Dragging a curve with a finger is better than with a mouse, and most students will have a phone in their hand.

What makes it work:

- The graph stays on screen. Controls sit in a sheet below it that can be pulled up or down.
- The app has its own maths keypad, so nobody hunts for `^`. The phone's keyboard is one tap away.
- Every handle is at least 44 pixels across, and what is being dragged is shown above the finger.
- Pinch to zoom, one finger to move.

What we leave out on a phone: seeing the list of curves, the tool and the keypad all at once. They take turns below the graph. Nothing else is missing.

## 5. Opening it

- **From the course site:** it is a page at `/graph-sketcher/`. Links to it open in their own window or tab, so the lesson stays where it was. A link can carry a graph, so a lesson on `y = f(x + 2)` can open that exact graph.
- **From a terminal:** `sketch "y = x^2 - 4" "area 0 to 3"` opens the browser with that on screen.
- **Inside the app:** the box where you type a curve understands the same words (`area 0 to 3`, `gradient at 2`, `inverse`), so a keyboard user never needs the mouse.

"Accessible from the command line" could mean the second or the third of these. Both share one small piece of code, so the plan does both.

## 6. Joining the course site

This repo builds a folder of plain files. A pull request on the course site copies in one numbered release of that folder, with its checksum. The course site never builds this repo and never downloads anything while it builds. Details: [spec 5](spec/5-architecture.md).

## 7. How it gets built

The thinking is done here, once, by the lead: types, behaviour, answers and tests. The code is then cut into packages that do not touch each other's files. Smaller models write most of them. See [work-packages.md](work-packages.md).

- The answers in `fixtures/` came from computer algebra and were checked a second way numerically. A builder cannot change them without a test failing.
- Another agent reviews every package. The hardest maths (features of a curve, drawing near asymptotes) gets a stronger reviewer.

## 8. Risks

| Risk | What we do |
|---|---|
| A wrong label teaches wrong maths | Answers from an independent source; a strict rule for "exact"; when unsure, say nothing |
| A curve is joined across an asymptote, the classic plotter mistake | Asymptotes are found from the equation, not guessed from the picture (spec 2.5) |
| `1/2x` and `e^2x` are read differently from what the student meant | The equation is always shown back set out properly, with a one-tap "Did you mean" |
| Too many buttons | One tool at a time, five tools, and a UX review before and after building |
| Slow on an old phone | A time budget for every redraw, tested |
| It grows into a computer algebra system | It does not solve, factorise or integrate symbolically. Not in any release |

## 9. Not included

Accounts, saving to a server, 3D, statistics plots, complex loci, solving equations step by step, symbolic integration, a native app.

## 10. Choices made, which the owner can change

1. Name: "Graph sketcher", at `/graph-sketcher/`.
2. Angles start in degrees at GCSE and radians above. Polar angles are always in radians.
3. Where `r` is negative, a polar curve is drawn dashed. Boards differ, so it can be switched to hidden.
4. `x^(1/3)` is drawn for negative `x` too, the same as the cube root.
5. Nothing is saved on the device. The address in the browser holds the graph, so a bookmark saves it. The course site's privacy page then stays true as written.
6. No open-source licence has been added. The code can be read by anyone but, without a licence, not reused. Adding one is the owner's decision.
