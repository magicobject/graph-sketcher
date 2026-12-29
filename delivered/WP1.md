# WP1 Parser: delivered

**Built:** `parseStatement` and `constantValue` in `src/core/parse.ts` (a tokeniser, a recursive-descent reader, the line-kind rules, domains and "Did you mean"). Extra tests in `test/unit/parse.test.ts`.

**What was hard:** functions without a bracket (spec 1.4), and keeping a suggestion to the part of the line it changes.

**What the next builder should know**

- A number in a tree is never negative: `-3` is `negate(3)`.
- A domain is on the statement, not in the body. Nothing here builds a `restrict` node.
- `log x` has base `{ kind: 'number', value: 10 }`. `exp x` and `e^x` are the same power of the constant `e`. Square and cube roots are `root` with degree 2 and 3.
- `Suggestion.replacement` is the whole new line, not just the changed part.
- `constantValue` has its own small evaluator, because `evaluate.ts` comes later (spec 1.1).
