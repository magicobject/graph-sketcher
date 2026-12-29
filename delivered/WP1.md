# WP1 Parser: delivered

**Built:** `parseStatement` and `constantValue`. `src/core/parse.ts` exports them; the parts are beside it:

| File | Holds |
|---|---|
| `parse-tokens.ts` | the tokeniser |
| `parse-expression.ts` | the recursive-descent reader, and the choice between ways of reading bars |
| `parse-constant.ts` | the value of a constant expression |
| `parse-line.ts` | the kinds of line, their refusals, and domains |
| `parse-suggest.ts` | "Did you mean" |
| `parse-describe.ts` | a tree written with enough brackets to show how it was read |
| `parse-failure.ts` | every refusal and its message |

Extra tests are in `test/unit/parse.test.ts`.

**What was hard:** bars, functions without a bracket, and keeping every suggestion true.

**What the next builder should know**

- A number in a tree is never negative: `-3` is `negate(3)`.
- A domain is on the statement, not in the body. Nothing here builds a `restrict` node.
- `log x` has base `{ kind: 'number', value: 10 }`. `exp x` and `e^x` are the same power of the constant `e`. Square and cube roots are `root` with degree 2 and 3.
- `Suggestion.replacement` is the whole new line, not just the changed part. It is only offered if that line can itself be read.
- `parse-describe.ts` is not how the app sets out maths. WP4's `format.ts` does that.
- `constantValue` has its own small evaluator, because `evaluate.ts` comes later (spec 1.1).
