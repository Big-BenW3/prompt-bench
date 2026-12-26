# prompt-bench

**Clone. Add keys. Test your models against ours.**

prompt-bench is an open-source, self-hosted benchmark harness for LLMs. It ships with a
maintainer-owned bank of test prompts — one suite per metric — and runs those same prompts
across as many models as you like, measuring **time-to-first-token (TTFT)**, total latency,
token cost, and **JSON schema adherence** with deterministic scoring.

No accounts. No cloud. No telemetry. Your API keys stay in `.env` on your machine.

## Quick start

```bash
git clone https://github.com/YOUR-ORG/prompt-bench.git
cd prompt-bench
cp .env.example .env     # paste the provider keys you want to test
docker compose up        # → http://localhost:3000
```

No Docker? Run it with Node 22+:

```bash
npm install
npm run build            # builds harness + sandbox + cli
npm run dev:web          # → http://localhost:3000
```

Want to try it with zero keys? The built-in `mock` provider echoes responses locally,
and [Ollama](https://ollama.com) works with no key at all (`ollama pull llama3.2`).

## Screenshots

Landing — dotted constellation hero, straight into the bench:

![prompt-bench landing](screenshots/00-landing.png)

Dashboard — provider status, suite bank, and run history at a glance:

![prompt-bench dashboard](screenshots/01-dashboard.png)

Suite run builder — pick cases and models; unconfigured providers stay collapsed:

![Run builder](screenshots/02-suite-run-builder.png)

Live results — streamed matrix, grouped failures, per-model pass rates:

![Run results](screenshots/03-run-results.png)

Playground — one prompt, many models, side by side:

![Playground](screenshots/04-playground.png)
## Usage

1. **Add keys** — edit `.env` with any of: OpenAI, Anthropic, Google, OpenRouter, Groq,
   Mistral, xAI, DeepSeek. Providers without a key are simply hidden. Hit **Test** on the
   dashboard to verify a key before running.
2. **Pick a suite** — or subset of cases — and the models to compare.
3. **Run** — results stream in live: pass/fail, TTFT, total time, tokens, cost.
4. **Compare & export** — per-model summary (pass rate, TTFT p50/p95, cost), schema
   violations with property paths, export as JSON / CSV / Markdown.

Everything is stored in a local SQLite file (`data/app.db`), so your run history persists.

### CLI

```bash
node packages/cli/dist/index.js status
node packages/cli/dist/index.js list

# run the JSON schema suite against two models
node --env-file=.env packages/cli/dist/index.js run \
  --suite json-schema \
  --models openai:gpt-4o-mini,anthropic:claude-sonnet-4-5 \
  --export report.md
```

> The CLI reads provider keys from environment variables. Use `--env-file=.env`
> (Node 22+) or export them in your shell first.

## The benchmark suites (`benchmarks/v1/`)

| Suite | Metric | Cases | How it's scored |
|---|---|---|---|
| `latency-ttft` | Time-to-first-token | 6 | No correctness — prompts engineered for predictable output lengths; p50/p95 TTFT + tok/s |
| `json-schema` | Structured-output adherence | 10 | Ajv validation; `strict` also fails undeclared extra properties (paths reported) |
| `instruction-following` | Verifiable constraints | 8 | Regex / contains / exact checks (IFEval-style) |
| `reasoning-math` | Multi-step reasoning | 8 | Numeric tolerance (plain or JSON-field extraction) |
| `extraction` | Field extraction | 6 | Exact match against golden values |
| `classification` | Short-output labeling | 6 | Exact label match |
| `long-context` | Recall over long inputs | 4 | Needle values in ~400-word documents |
| `coding` | Code generation | 8 | Hidden unit tests in a sandbox (Docker or subprocess) |

Every case is a single YAML file: prompt (with `{{fixtures}}`), optional JSON Schema,
validator + expected output, difficulty, tags. See
[`benchmarks/v1/json-schema/invoice-001.yaml`](benchmarks/v1/json-schema/invoice-001.yaml)
for the canonical example.

### Methodology notes (the honest bits)

- **TTFT** = time from request dispatch to the first streamed content delta, measured
  per-chunk by the harness. Total latency and tokens/sec are derived from the same stream.
- **Cost** is recomputed from the shipped pricing table (`packages/harness/src/providers/catalog.ts`,
  approximate list prices — verify with your provider) using provider-reported token usage
  where available, estimates otherwise (flagged in results).
- **JSON mode**: OpenAI uses native `json_schema` structured output; other providers get
  schema-in-prompt instructions (recorded as `formatMode: prompted` vs `native` in results).
- Temperature defaults to 0 for deterministic scoring; latency cases repeat 3×.
- Scores are non-deterministic across runs/providers — that's the point of measuring them
  yourself with your own keys, in your own region, today.

## Coding sandbox safety

Coding cases execute model-produced code. Two modes (`SANDBOX_MODE`):

- `docker` (recommended for anything untrusted): `--network none`, CPU/memory caps,
  all capabilities dropped, killed on timeout.
- `subprocess` (default): runs on your own machine with a minimal environment (API keys
  stripped) and a hard timeout/cleanup. Only use when you trust the models you're testing.

## Project structure

```
benchmarks/                 maintainer-owned prompt suites (YAML)
packages/harness/           engine: provider adapters, streaming/timing, validators, SQLite store
packages/sandbox/           sandboxed code execution for coding cases
packages/cli/               `promptbench` CLI (status / list / run / runs)
apps/web/                   local web UI (Next.js) — dashboard, run builder, live results, playground
```

## Contributing

New prompt cases are the most valuable contribution. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
