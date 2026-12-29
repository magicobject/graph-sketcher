# Rules for anyone building this, people and agents

1. **Read your work package in `docs/work-packages.md` and the spec sections it names. Nothing else is needed.** Build that package only.
2. **The mark scheme is fixed.** Do not edit `fixtures/`, `test/acceptance/`, `test/support/`, `src/core/types.ts` or `src/app/actions.ts`. If one looks wrong, stop and tell the lead: say which test, what it expects, and what you think is right. Never work round it.
3. **Do not change an exported function's name, parameters or result type.** Other packages are being built against them.
4. A package is finished when its tests pass, `npm test` is green, and it has added `delivered/<its id>.md` (work-packages.md, "Done means"). Add your own unit tests in `test/unit/` for anything the acceptance tests miss.
5. **No runtime dependencies.** Build and test tools only, and only the ones named in the spec.
6. **Nothing leaves the device.** No network requests, no analytics, no cookies, no storage. Typed text is never turned into HTML or code. `test/meta/project-rules.test.ts` checks this.
7. TypeScript, strict. No `any`, no `as` to silence an error, no `@ts-ignore`. End every `switch` over a union with a `never` check.
8. Names say what a thing is for: `verticalAsymptoteAt`, not `va` or `val`. Units go in the name (`widthPx`, `angleRadians`).
9. **An honest gap beats a wrong answer.** If the app cannot work something out, it says so. It never shows a rounded number as exact.
10. Words a student reads use British school English and exam terms: gradient, turning point, translation, stretch, scale factor, numerator, denominator. Write `2x` and `(x + 1)(x - 2)`, never `2 × x`. Inverse functions are `sin^-1`, `sinh^-1`.
11. No personal name, address or phone number anywhere in this repo. Write "the owner".
12. Every change is a branch named `claude/...` and a pull request. No agent reviews its own work. The lead merges a pull request once its checks are green and its independent review has passed (owner's decision, 29 December 2026). Builders and reviewers never merge.
