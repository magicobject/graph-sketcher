# Spec 5: architecture

## 5.1 Shape

```
src/core/    the maths: pure functions, no page. Types in types.ts.
src/app/     state.ts (one state, changed only by actions), history.ts (undo)
src/draw/    turns state into SVG: axes, curves, labels, shading, handles
src/ui/      entry box, curve list, tool panels, keypad, sheet, announcements
src/main.ts  puts them together
cli/         the terminal command
```

Arrows point one way: ui and draw may use app and core; app may use core; core uses nothing. `test/meta` checks the imports.

- **One state.** `AppState` is everything a link holds. It changes only through `update(state, action)`, a pure function, where `Action` is a union. What is mid-drag, focused or open is separate (`UiState`) and never goes in a link. Both types are in `src/app/actions.ts`, which only the lead changes.
- **SVG, not canvas.** Sharp at any size, prints well, and tests can look inside it. The engine limits the number of points, so it is fast enough.
- **No framework.** Plain TypeScript and the DOM through a small `element(tag, attributes, children)` helper that only ever sets text as text.
- **Building:** esbuild, the one build tool. Output is `dist/`: `index.html`, one CSS file, one JS file, the fonts. No inline script. File names carry a hash of their contents.

## 5.2 Links

A link longer than 20,000 characters is ignored as a whole, before anything else is done with it, so a damaged one cannot freeze the page. The app never makes one that long: `encodeState` writes at most 6 lines, each cut to 200 characters as below.

After `#`, so the graph is never sent to a server or kept in its logs. Written as ordinary `name=value` pairs, each decoded with `decodeURIComponent`. **Do not use `URLSearchParams`:** it turns `+` into a space, so a hand-written `#line=x^2+1` would draw the wrong curve.

| Name | Value | Default |
|---|---|---|
| `v` | 1 | must be 1 (or absent), otherwise the whole link is ignored |
| `level` | gcse, a-level, further | a-level |
| `unit` | deg, rad | deg at gcse, otherwise rad |
| `line` | one curve; repeat for more. If it cannot be decoded, its raw text is kept, so that line numbers do not shift. Control characters and characters that change the direction of text (U+061C among them) become spaces. First 6 kept, each cut to 200 characters | none |
| `selected` | 0 to 5, and a line that exists | 0 |
| a slider letter | a finite number from -1e6 to 1e6 | absent |
| `range` | the ends of a slider, and its step if it has one: `k,0,5` or `n,1,8,1`. Repeat for more letters; the first for a letter wins, even if it is bad. Exactly three or four parts, a slider letter first, within the limits of spec 3, E7a | -5 to 5 with no step. A bad one is ignored whole, never mended |
| `tool` | explore, transform, inverse, gradient, area | explore |
| `at` | for gradient, a number from -1e6 to 1e6; for inverse, the same, an x inside the chosen stretch | 0; null |
| `chord` | for gradient, the distance h, from 0 to 1e6 | null |
| `from`, `to`, `strips`, `against` | for area. Both limits are needed and are from -1e6 to 1e6; `strips` is 1 to 100; `against` is the number of a line that exists, 0 to 5, and is not the selected line | tool becomes explore; strips null; against null (the x-axis) |
| `step` | for transform; repeat, at most 8. `move,3,-2`, `sx,0.5`, `sy,3`, `rx`, `ry`, `modout`, `modin`, `recip` | bad steps are dropped. Numbers in `move` are from -1e6 to 1e6; the size of a stretch factor is from 1e-3 to 1e3 |
| `window` | left,right,bottom,top. Finite, left < right, bottom < top. The width and the height are each from 1e-7 to 1e8, and each at least 1e-10 of the size of that axis's furthest edge from 0. This is ten times looser than where zooming stops (2.10), so rounding and the shape of the screen never lose a window the app made. The `window` command has the limits of zooming itself | null (fit) |
| `sketch` | 1 | off |
| `negr` | hide | r < 0 is drawn dashed |

Unknown names are ignored. `encodeState` leaves out defaults. It writes each `range` after the slider letters, in the order of the letters. A range that says only the default (`a,-5,5`) is the same as none, in a link and on the screen. Numbers are written in full so nothing changes on a round trip. Links stay readable: only characters that would change the meaning (`& # %`), that an address cannot hold, or that could end a link early when it is pasted into a page or a message (`"`, `<`, `>` and the backtick) are escaped. Commas, `=`, `+`, `^`, `|` and brackets are not. The address is replaced, not added to the browser's history, at most once every half second.

The core allows a link with no lines. The interface then shows the first-visit example.

## 5.3 Security

Threats considered: a hostile link; hostile text in the entry box; anything that would send a child's data away.

- Text is parsed into a tree. It is never run, and never becomes HTML. Everything reaches the page as text nodes, or as MathML built from `MathNode`.
- Limits: 200 characters a line, 60 deep, 6 lines, 8 steps, 20,000 points a curve, 40 features of a kind, 2,000 parts in an integral. After references are expanded an expression may have at most 2,000 parts: `f(f(f(x)))` can grow very fast. Beyond that, `expandReferences` answers `too-big`, and it stops as soon as it passes the limit.
- No network, storage, cookies, analytics or third parties. It works under the course site's content security policy as it stands: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'`. The browser tests serve the app with exactly that header.
- No personal data is collected. **If anything that sends or stores data is ever proposed, that is a new design and goes to a security review first.**
- The app may not be shown inside another page's frame (`frame-ancestors 'none'`, set by the course site). A lesson that wants a graph links to it.

## 5.4 Joining the course site

1. A release here is a tag, `v1.0.0`, with `dist/` attached and its SHA-256.
2. A pull request on the course site copies `dist/` to `vendor/graph-sketcher/`, with `version.json` (version, checksum). A script there does it: `node scripts/update-graph-sketcher.mjs v1.0.0`.
3. The course site's build copies the folder to `public/graph-sketcher/` and stops if the checksum is wrong.
4. The course site adds: an entry in its list of applications and its smoke tests; caching for the hashed files; a link from the Courses page; its own page checks.
5. Links open with `target="graph-sketcher"`, so a second link reuses the same window. They are ordinary links: they work with JavaScript off, and no pop-up blocker stops them.

Why copy, rather than install as a package: the live site's build then cannot fail or change because of this repo, and a reviewer sees exactly what goes live.

Going live on the course site is a separate decision for the owner.

## 5.5 Browsers

The last two years of Chrome, Edge, Firefox and Safari, including iPhone and Android. All support MathML.
