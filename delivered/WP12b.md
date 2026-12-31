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

## Fixes: looks

What changed after the first reviews of the screens, in the drawing code, the styles and print.

- **Labels** (`labels.ts`, `scene.ts`). Placed in the order turning points, y-intercepts, roots, asymptotes, other features, meetings, then the equations of circles, regions and the like. A thin line crosses no curve, label or other thin line (an asymptote only when there is no other room), and is at most 30 pixels long on a graph under 600 wide (66 on a wide one). A number on an axis makes way for a label that has nowhere else to go. Only a turning point or the name of a region may lie over an axis or an asymptote, and only when there is no other room.
- **One dot and one label for one place**, whichever curves it belongs to. Tapping it says everything that happens there. A label that is dropped leaves its dot, and `Scene.hasUnlabelledPoints` puts a note beside the buttons, or straight under the graph on a narrow screen, where it would hide the curve.
- **Sketch style** labels every curve, not only the chosen one: K2 lists what an exam sketch must show. It has holes and corners now.
- **Axis numbers** go to the other side of their axis when something is drawn through them, and go when both sides are taken or a label gives the point. sin(πx) has decimal marks.
- **Region edges** have looks of their own, `boundary` and `boundary-strict`, on the graph, in the list and in print.
- **Print** is drawn for a page of A4 held upright: 800 by 1090, scaled to the paper. It finds its own features.
- **Fit** stays clear of the buttons through `draw/strips.ts`, which wraps the fit in `model.ts`.
- **The buttons on the graph** are two rows that wrap. All of them are in `topRight` and `bottomRight`; `topLeft` is empty.
- **A long equation** in the list drops to a line of its own, is written up to a quarter smaller, and after that as words that wrap.
- **On a narrow screen** `--graph-height` in `explore.css` sets the height of the graph and of the menu. It is 45dvh while there are examples to choose from.

For WP13: the tool tabs go in `main.ts` at the comment straight after `curves.root`, and the sliders, point box, polar controls and Key features come after them.

Three existing tests changed. In `explore.spec.ts` the test of f and g now selects y = f(x - 3), because only the chosen curve is labelled, and the test of Fit waits for the circle to be drawn before it measures it. One in `scene.test.ts` looked for 180 and π among the axis numbers of sin x. Those are roots with labels, so their numbers are now left out, and it looks for 90 and π/2.

Not done: the room Fit leaves for the buttons is for text of the usual size. At twice the text size on a phone, where the top row wraps, a high point can still be near the second row.
