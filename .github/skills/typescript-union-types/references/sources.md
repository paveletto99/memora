# Sources

## Official and high-trust sources

- OpenAI Codex Agent Skills documentation: a skill is a directory with a required `SKILL.md`; `name` and `description` are required metadata.
  - https://developers.openai.com/codex/skills
- TypeScript Handbook: union types, discriminating unions, and the `NetworkState` example.
  - https://www.typescriptlang.org/docs/handbook/unions-and-intersections.html
- TypeScript Handbook: narrowing, discriminated unions, and `never` exhaustiveness checking.
  - https://www.typescriptlang.org/docs/handbook/2/narrowing.html
- TypeScript 4.9 release notes: `satisfies` validates shape without changing the resulting inferred type.
  - https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-9.html
- typescript-eslint `switch-exhaustiveness-check`: reports missing cases for union/enums in switch statements.
  - https://typescript-eslint.io/rules/switch-exhaustiveness-check/

## Company / engineering style resources

- Google TypeScript Style Guide: use structural types, avoid `any`, prefer `unknown`, be careful with `| null` / `| undefined` aliases, and prefer interfaces for object shapes.
  - https://google.github.io/styleguide/tsguide.html
- Shopify Engineering: tagged unions/discriminated unions can make invalid combinations physically impossible to pass.
  - https://shopify.engineering/write-code-without-reading-it

## Repository / library patterns

- Effect `Data.tagged` and `Data.taggedEnum`: typed constructors for tagged values and tagged unions, often using `_tag`.
  - https://effect-ts.github.io/effect/effect/Data.ts.html
- ts-pattern GitHub repository: exhaustive pattern matching for TypeScript, useful when project complexity justifies it.
  - https://github.com/gvergnaud/ts-pattern
- XState repository/docs: for workflows that are better represented as finite state machines/statecharts rather than hand-written unions.
  - https://github.com/statelyai/xstate
  - https://stately.ai/docs/xstate

## Opinionated synthesis

The most broadly maintainable TypeScript union style is:

1. Use discriminated unions for closed sets of variants.
2. Keep external inputs as `unknown` until parsed.
3. Use `switch` + `assertNever` or `satisfies never` for simple matching.
4. Use `satisfies Record<Union, Value>` for complete lookup tables.
5. Avoid broad `default` clauses that hide newly added union members.
6. Avoid pretending open-world event streams are closed-world unions.
