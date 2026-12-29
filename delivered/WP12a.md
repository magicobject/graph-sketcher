# WP12a: the build and the empty page

## Built
- `npm run build` (`scripts/build.ts`): `dist/` with `index.html`, one hashed stylesheet, one hashed script, six Source Sans 3 files (Latin and Greek at 400, 600, 700) and their licence. `dist-cli/sketch.js` once `cli/sketch.ts` exists.
- `src/draw/element.ts`: `element`, `svgElement`, `mathElement`. Strings become text. Refused: `on...` and `srcdoc` attributes; any `href`, `xlink:href`, `action`, `formaction` or `src` that is not `#...`, relative or `https:`; and the script, style, iframe, object, embed and SVG animation tags.
- `src/styles/base.css`, `src/index.html` and `src/main.ts` (the empty frame).
- `scripts/test-server.ts`, Playwright (`npm run test:browser`) and a `browser` job in the gate.

## Was hard
The script is a classic one, not a module: Chromium blocks module scripts from a `file:` address.

## For the next package
- Put a new stylesheet in `src/styles/`; the build picks it up (`base.css` first, `phone.css` last, the rest by name). Do not import CSS from TypeScript.
- Append to `.panel` and `.graph-area` (made in `main.ts`). Buttons, inputs and `role="tablist"`/`role="tab"` are already styled; also `.primary`, `.card`, `.note`, `.visually-hidden`. Put a checkbox inside its `label`, which makes the 44 pixel touch area. Use the colour tokens, and `aria-pressed` or `aria-checked` for something that is on.
- Make elements only with `element.ts`, and listen with `addEventListener`.
- Browser tests are `test/browser/*.spec.ts` (`*.test.ts` would be run by `npm test`). The server uses port 4823; set `GS_TEST_PORT` if another copy of the repo is running.
- WP11: `cli/sketch.ts` is bundled into one ES module; a `#!/usr/bin/env node` line is added if it has none.
- Source Sans 3 here has no arrows, square root, or "less than or equal" signs; those fall back to a system font.
