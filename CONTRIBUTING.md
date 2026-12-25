# Contributing to prompt-bench

Thanks for helping grow the benchmark bank. The most valuable contribution is a new
test case (or a better one).

## Adding a benchmark case

1. Pick a suite under `benchmarks/v1/<suite>/` (or propose a new suite — see below).
2. Copy an existing case file in that suite and edit it. One case per file,
   filename = slug, e.g. `json-schema/weather-003.yaml`.
3. Required fields:
   - `id`: `<suite>/<filename-without-extension>` — must match exactly
   - `suite`, `version: 1.0.0`, `difficulty` (`easy|medium|hard`)
   - `prompt.system` / `prompt.user` — use `{{fixture_name}}` placeholders for long inputs
   - `fixtures` — every placeholder must be defined here
   - `validator` — one of:
     - `exact` → `validator.expected` (string)
     - `contains` → `validator.expected` (string or list of strings)
     - `regex` → `validator.pattern` (single-line patterns; JS `RegExp`, no flags — anchors only match at string start/end, so design prompts for single-paragraph answers)
     - `numeric_tolerance` → `validator.expected` (number), optional `validator.tolerance`, optional `validator.field` (read number from that JSON field)
     - `json_schema` → top-level `schema`, `validator.strict: true` recommended
     - `code_test` → `validator.language` (`python`|`javascript`), `validator.tests` (asserts appended after the model's code block)
     - `latency` → no expected output; `repeats: 3` recommended
4. Make the expected output unambiguous. If a reasonable model could answer differently
   and still be right, tighten the prompt ("Reply with only …") or loosen the validator.
5. PRs are validated in CI: YAML parses, schema checks pass, IDs/placeholders consistent.

### Proposing a new suite

Open an issue first describing the metric and how it will be scored deterministically.
Scores in prompt-bench never use an LLM judge in v1 — if your metric can't be checked
programmatically, it probably belongs elsewhere.

## Code

```bash
npm install
npm run build        # harness + sandbox + cli
npm run test         # harness unit tests
npm run dev:web      # web UI at http://localhost:3000
```

- TypeScript ESM throughout; imports use `.js` extensions (NodeNext).
- Keep provider-specific quirks inside `packages/harness/src/providers/` — the runner
  only sees the `ProviderAdapter` interface.
- Keys: never log, never send to the browser after entry, redact from errors.
- Pricing changes: edit `packages/harness/src/providers/catalog.ts` (approximate list
  prices; note the date in your PR description).

## Reporting bugs

Include: provider + model, suite/case id, the exact error, and whether it reproduces
with the `mock` provider. **Never paste API keys or full `.env` files.**
