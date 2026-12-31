# WP12b Explore and sketch style (delivered, with one test failing)

**Built:** the first real interface. `src/app/` gained the state update and the undo history (100 deep; a drag, a run of typing or a slider run is one step). `src/draw/` turns state and size into a "scene" (`scene.ts`, tested in node) and `render.ts` draws it as SVG. `src/ui/` holds the equation box, curve list, level choice, sliders, point box, polar controls, facts table, commands, help, menu, print, links and the gestures. `src/styles/explore.css` is the look. Browser tests are in `test/browser/`, one or more for each of E1 to E10, K1 to K4, P1 to P3, P5, P6, C1, C2, S1 to S3 and X1 to X10, the rows of spec 4.5 and its touch order (rule 5 apart), and journeys 1, 9, 10 and the first half of 6.

## The failing test

`test/browser/build.spec.ts`, "a changed file gets a new name", wants the css, script and page together to be under 120,000 bytes **uncompressed**. They are about 216,000, and `src/core` alone is about 134,000 of that when minified, so no interface could pass it. Spec 4.8 asks for 120 KB **compressed**, and the app is 74 KB compressed (`speed.spec.ts` checks that). The old test was left as it is for the owner or the reviewer to decide. The suggested change is to have it add up `gzipSync(...)` lengths, or to delete those three lines now that `speed.spec.ts` has them.

Two looks tests in `page.spec.ts` were changed because the app now has real controls: the 44 pixel check looks only at controls on screen, and the focus ring check takes the first box named "Equation" (the app's own).

## Measured (desktop, this laptop)

- Compressed size, fonts apart: 74 KB.
- Ready, with features, from the local server: about 320 ms.
- Drag to drawn with three curves: median 9 ms, 90th percentile 11 ms. Not measured on a phone.

## What was hard

- Labels. They avoid each other, curves, buttons and axis numbers. A label with no room within 66 pixels of its point is now left out (the dot stays, and a tap says what it is), because longer leader lines crossed other curves on phones. In sketch style that drops the dot too, so a crowded sketch on a small screen (sin x at 320 pixels) does not label everything.
- Presses that arrive faster than the screen redraws: zoom and pan read the model, not the last picture.

## Choices that differ from the specs, or that they do not settle

- Lines are normalised for angles before references are expanded (spec 2.1 and `references.ts`), not after.
- Fit uses a smaller vertical span for waves (3) and fits polar and parametric curves to their own size (2.5). E9's -10 to 10 would flatten sin x and shrink a cardioid to a dot.
- A polar curve gets no Degrees | Radians switch: its angles are always radians.
- The first-visit line says "drag the graph to move it", not "drag the curve": dragging a curve is Transform (WP13).
- In release 1 there is no "Tools" tab list. A tool command says it is coming soon.
- The level button is in the panel's header, before the box, as in the mock-up. X10 lists the box first.
- "inflection" is not written on the graph where the point is also a root.
- Choosing a curve is not a step to undo.

## Not done

- The bubble above the finger while a handle is dragged (the dot's label shows the value), and the arrow at the edge for a dot that has left the screen (4.5).
- The dot stops at its own curve's features, not where it meets another curve.

## For WP13

- Tabs and tool panels go in `main.ts` at the comment marked WP13, before `facts.root`.
- `ui/commands.ts` answers tool commands; replace `toolMessage`.
- Handles: follow the trace dot (`graph-view.ts`, `gestures.ts`), a real element with `role="slider"` over the SVG. `isOnHandle` knows of one handle; spec 4.5 rule 2 needs "the nearer of two".
- A drag on the selected curve (rule 5) starts in `gestures.ts`, mode `pressed`.
- Draw new things by adding to the scene, not by touching the page.

## For WP14

- Mount the sheet and keypad in `main.ts` at the comment marked WP14. `entry.box` is what the keypad types into; typing must fire `input`, and Enter is read on `keydown`.
- The narrow layout is in `explore.css` under `max-width: 899px`: graph 58dvh, panel beneath. The menu's height is tied to that 58dvh, so change both together.
- `ScreenState.sheet` and `isTyping` are there and unused.

## Running it

Another builder shared the machine, so the browser tests were run with `GS_TEST_PORT=4931`.
