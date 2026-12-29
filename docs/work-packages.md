# Work packages

Each package is one branch, one pull request, one builder. Packages in the same wave share no files, so they can be built at the same time.

**How to use this with an agent.** Give it this repo and say: "Build WP7. Follow CLAUDE.md." That should be enough. If it is not, the spec is at fault: fix the spec, not the agent.

Paths are inside `src/` unless they start with a folder that is not.

| Package | Files it owns | Spec | Needs | Builder | Reviewer |
|---|---|---|---|---|---|
| **Wave 1** | | | | | |
| WP1 Parser | `core/parse.ts` | 1 | - | Sonnet | Opus |
| WP9 Axes, zoom and fit | `core/view.ts` | 2.10 | - | Haiku | Sonnet |
| WP12a Build and empty page | `package.json` (with the `bin` entry for `sketch`), `scripts/`, `index.html`, `styles/base.css`, `draw/element.ts`, the test server, Playwright, `gate.yml` | 4.4, 5.1, 5.3 | - | Sonnet | Opus |
| **Wave 2** | | | | | |
| WP2 Values | `core/evaluate.ts` | 2.1 to 2.3 | 1 | Haiku | Sonnet |
| WP10 Links and commands | `core/link.ts`, `core/command.ts` | 3.8, 3.10, 5.2 | 1 | Haiku | Opus |
| **Wave 3** | | | | | |
| WP3 Differentiate | `core/differentiate.ts`, `core/references.ts` | 2.1, 2.4 | 2 | Sonnet | Opus |
| WP11 Terminal command | `cli/` | 3.9 | 10 | Haiku | Sonnet |
| **Wave 4** | | | | | |
| WP4 Writing maths | `core/format.ts`, and `simplify` in `core/differentiate.ts` if a derivative is not written as the tests ask | 2.7, 1 | 3 | Sonnet | Opus |
| **Wave 5** | | | | | |
| WP5 Features | `core/analyse.ts`, `core/trouble-spots.ts`, `core/find-zeros.ts` | 2.5 | 3, 4 | **Opus** | Opus, separate |
| **Wave 6** | | | | | |
| WP6 Drawing curves | `core/sample.ts` | 2.6 | 5 | Sonnet | Opus |
| WP7 Areas | `core/integrate.ts` | 2.8 | 5 | Sonnet | Opus |
| WP8 Transform and inverse | `core/transform.ts`, `core/inverse.ts` | 2.9 | 4, 5 | Sonnet | Opus |
| **Wave 7** | | | | | |
| WP15a Property tests | `test/properties/` | test plan 3 | 6, 7, 8 | Sonnet | Opus |
| WP12b Explore and sketch style | `app/state.ts`, `app/history.ts`, `draw/`, `ui/entry.ts`, `ui/curves.ts`, `main.ts`, `styles/explore.css` | 3.1, 3.2, 3.7 except P4, 4 | 6, 9, 10, 12a | Sonnet | Opus and UX |
| **Wave 8** | | | | | |
| WP14 Phone sheet and keypad | `ui/sheet.ts`, `ui/keypad.ts`, `styles/phone.css`, its lines in `main.ts` | 4.1, 4.3, 4.5 | 12b | Sonnet | UX |
| **Release 1** | | | | | |
| **Wave 9** | | | | | |
| WP13 Transform, inverse, gradient and area panels | `ui/tools/`, `draw/tools/`, `styles/tools.css`, its lines in `main.ts` | 3.3 to 3.6, P4, dragging the curve in 4.5 | 7, 8, 14 | Sonnet, one tool at a time | Opus and UX |
| **Wave 10** | | | | | |
| WP15b Remaining browser tests | `test/browser/` | test plan 4 | 13 | Haiku, from the numbered list | Sonnet |
| WP16 Join the course site | a pull request on the course site | 5.4 | 15b | Sonnet | Opus and security |

WP12b, 13 and 14 each write the browser tests for their own criteria as they go. WP15b fills the gaps and adds the journeys, and is not written by whoever built the interface.

## Why these builders

- **Haiku** where the spec leaves nothing to decide and the tests cover everything.
- **Sonnet** where the code has shape to it.
- **Opus** for WP5 only. A wrong feature is a wrong fact in front of a student, it takes numerical judgement, and everything after it depends on it.

If a builder fails its tests twice, move the package up one model rather than trying a third time.

## Done means

1. Its acceptance tests pass, `npm test` is green, and there is a file `delivered/WP7.md` (for WP7) with a few lines: what was built, what was hard, what the next builder should know. That file switches the package's tests on.
2. The reviewer has read the code against the spec, tried five inputs of their own that are not in the tests, and said so in the pull request.
3. No mark-scheme file has changed.

## If a test looks wrong

It may be. The acceptance tests were written before any code, so none has yet been seen to pass. Stop and tell the lead. The lead checks by hand, corrects the test or the spec, and runs `node test/support/write-checksums.ts` in a separate pull request.
