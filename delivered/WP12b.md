# WP12b Explore and sketch style (delivered)

**Built:** the first real interface. `src/app/` gained the state update and the undo history (100 deep; a drag, a run of typing or a slider run is one step). `src/draw/` turns state and size into a "scene" (`scene.ts`, tested in node) and `render.ts` draws it as SVG. `src/ui/` holds the equation box, curve list, level choice, sliders, point box, polar controls, facts table, commands, help, menu, print, links and the gestures. `src/styles/explore.css` is the look. Browser tests are in `test/browser/`, one or more for each of E1 to E10, K1 to K4, P1 to P3, P5, P6, C1, C2, S1 to S3 and X1 to X10, the rows of spec 4.5 and its touch order (rule 5 apart), and journeys 1, 9, 10 and the first half of 6.

## Tests changed

`test/browser/build.spec.ts` had wanted the app under 120,000 bytes uncompressed. Spec 4.8 is about the compressed size, so the lead removed that check; `speed.spec.ts` has the right one.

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

## Fixes: behaviour

What changed after the first review of the interface, and how it works now. The tests are `test/unit/fixes-behaviour.test.ts` and `test/browser/fixes-behaviour.spec.ts`.

- **Text that may still be a command** (`src/ui/typing.ts`, `src/ui/session.ts`). While the text in the box could still become a command ("a" on the way to "area"), or something has only been deleted, it is drawn but is not a step to undo. It becomes a step when the next key rules a command out, on Enter, or on leaving the box. If it turns out to be a command, it is dropped, so the curve, the box and the history are what they were, however slowly it was typed.
- **A playing slider** is laid over the state in the same way, and kept as one step when it stops. Undo and Redo stop it first. The clock is in `sliders.ts`; the value is in the session.
- **A slider holds a fitted window still** by storing it as the chosen window, in the same step.
- **The window that fits** (`src/draw/fit.ts`) comes from `src/draw/scan.ts`, a quick look along each curve by numbers alone that takes a millisecond or two. It never waits for the key features. What is written on the graph still always comes from the core.
- **Key features** are looked for one line, or one pair of lines, for each turn of the clock (`searchForFeatures` in `src/draw/features.ts`, run by `src/ui/model.ts`). Work out of date is dropped. A job expected to take over 250 ms is not begun, and after 1.5 seconds of work in all the search stops; either way the graph says that it can't label or mark everything. The expected time is a guess from the length of the expression and how often the curve turns and shoots off.
- **The dot** (`src/draw/trace.ts`) can only be where the curve is drawn. A key press steps over a gap. A tap goes to the nearest point of the curve, however steep. A height the curve is only getting close to is marked "≈", even before the asymptotes are known.
- **Nothing to see** (`src/draw/nothing.ts`): a curve being typed out of view is fitted again as part of the same step. Otherwise the graph offers Fit, or says why there is nothing to draw.
- **Numbers from the student** (`writeTyped`, `src/ui/number-box.ts`) are written in full, or exactly, or with "≈".

- **A curve is worked out once** for each window (`src/draw/remember.ts`), not each time a label or another line changes. A picture that takes over 200 ms to draw is moved about as it is during a drag, and drawn afresh when the drag ends.

`parameterWords(lines, parameters)` in `src/draw/words.ts` gives the slider values ("a = 3"), for print to use too.

Known limit: working out where a very hard curve goes is done by the core (`src/core/sample.ts`) in one piece, about a third of a second for each. Six of them still hold the page up for two or three seconds when it opens, and moving a slider on them is slow.
