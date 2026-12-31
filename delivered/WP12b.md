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
- **Nothing to see** (`src/draw/nothing.ts`): a curve being typed out of view is fitted again as part of the same step. Otherwise the graph offers Fit, or says that it can't find any points to draw. It never says that there are none, because it has only tried some places. The one exception is a point or half-line whose numbers have no value, which is known.
- **Numbers from the student** (`writeTyped`, `src/ui/number-box.ts`) are written in full, or exactly, or with "≈".

- **A curve is worked out once** for each window (`src/draw/remember.ts`), not each time a label or another line changes. A picture that takes over 200 ms to draw is moved about as it is during a drag, and drawn afresh when the drag ends.

What the second review changed:

- **Beside an asymptote** the height of the curve does not count towards the window, so 1/cos x opens about 5 units high each way in both units. Two curves meet only where the gap between them closes, not where one of them shoots off past the other. A real root, turning point or meeting near an asymptote still counts.
- **100/x** and the like are seen: if less than a third of a curve between two asymptotes is inside the window, the window reaches twice as high as the nearest part of it. This is done last, for the window of all the curves together.
- **Both axes** are always in the window of y = ... curves. A curve that stays clear of the x-axis, such as x^2 + 50, is shown to half as high again as it begins. A curve far to one side is therefore small: ln(x - 50) has the right-hand sixth of the window.
- **Closed curves** are followed out to a box from -100 to 100 and shown whole, with a margin of 10% where the rest of Fit has 15%, so that x^2 + y^2 = 400 keeps within its earlier limit. An equation in more than 12 pieces is not followed.
- **Under 480 px wide** a wave in radians opens from -π to π. Two waves together count only their meetings in that turn; a wave with any other curve still shows every meeting from -10 to 10. A link with no window in it is fitted afresh for the screen that opens it, and a slider or a drag puts the window in the link. Print uses the x and y ranges of the screen.
- **Heights that are 0 but for rounding** read 0: sin x at 180 degrees. The curve must have a zero there, so e^x at -30 keeps its tiny height.
- **Degrees or Radians during a play** fits the curves again.
- **Opening a link just after typing** could be undone by the address being written late. The writer now leaves an address alone that it did not write itself.

Not cured: features are looked for between -10 and 10, so (x - 12)^2 + 1, which has no root to look further for, opens without its minimum point.

Tests that changed: the unit and browser tests of "No points fit" and "has no real values" have the new words, and the windows for ln(x - 50) and √(x - 20) are allowed to be wider, because the y-axis is now in them.

`parameterWords(lines, parameters)` in `src/draw/words.ts` gives the slider values ("a = 3"), for print to use too.

Known limit: working out where a very hard curve goes is done by the core (`src/core/sample.ts`) in one piece, about a third of a second for each. Six of them still hold the page up for two or three seconds when it opens, and moving a slider on them is slow.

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

## Fixes: looks, last round

The tests are `test/unit/looks-traced.test.ts` and `test/browser/fixes-look-last.spec.ts`.

- **The coordinates of the dot** are placed first and never left out (`isAlwaysShown` in `labels.ts`). With no clear space they go on a white plate above the dot, or below it at the top edge, moved along or further off to be clear of a button. The other labels go round it. A dot outside the window has no label.
- **Each axis keeps two numbers** in the accurate style. Those nearest to 0 come back, over a curve if need be; the marks are closer together where the buttons leave room for fewer than two, and if labels are in the way they are placed again round the numbers.
- **The y-intercept** may now sit closer to the level of its point, which is what 1/(x - 1) + 2 needed.
- **The menu** is placed on the screen, not in the graph, by `menu.ts`, so it opens over the panel. `--graph-height` no longer sets its height.
- **Help** has a top bar with the heading and Close, and the rest scrolls. The table of keys is hidden where there is no mouse or trackpad (`any-pointer`); the choice about single-key shortcuts stays.
- **The note with Fit** passes the keyboard to the graph when it goes.
- **The note about labels** now reads "Some points are not labelled. Tap a dot to see what it is, or zoom in." Spec 3, K3 still has the old words.

## Final fix after the last review

- A tap or a key press at the top of `(cos t, sin t)`, `r = 2` and curves like them read (≈ 4.90 × 10^−12, 1). `snapToStep` kept 12 figures, which put t too far from π/2. It keeps 15 now, and the reading is (0, 1).
- Tests added: ten curves tapped and stepped to by keys, short numbers at every zoom, curves that shoot off together never "meeting", and a real tap in the browser.
- Not cured: curves that touch 0 without crossing it, and holes at height 0. Both are in `docs/later.md`.
