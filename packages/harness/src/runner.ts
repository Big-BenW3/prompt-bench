/**
 * Benchmark runner: streams each case/target pair through a provider
 * adapter, times it, estimates or captures token usage, scores the output.
 */
import { getProvider } from "./providers/registry.js";
import type { ProviderAdapter } from "./providers/registry.js";
import { emptyUsage } from "./types.js";
import type {
  BenchmarkCase,
  CaseResult,
  ChatRequest,
  CodeTestRunner,
  FormatMode,
  ModelPricing,
  ModelSummary,
  RunSummary,
  RunTarget,
  TokenUsage,
} from "./types.js";
import { validateOutput } from "./validators.js";

/** USD cost of a token usage record under a model's pricing (per-1M rates). */
export function computeCost(pricing: ModelPricing, usage: TokenUsage): number {
  const cacheRate = pricing.cacheReadPer1M ?? pricing.inputPer1M;
  const reasoningRate = pricing.reasoningPer1M ?? pricing.outputPer1M;
  return (
    (usage.inputTokens * pricing.inputPer1M) / 1e6 +
    (usage.outputTokens * pricing.outputPer1M) / 1e6 +
    ((usage.cacheReadTokens ?? 0) * cacheRate) / 1e6 +
    ((usage.reasoningTokens ?? 0) * reasoningRate) / 1e6
  );
}

/** Rough token estimate: ~4 characters per token, at least 1 when non-empty. */
export function estimateUsage(inputText: string, outputText: string): TokenUsage {
  const estimate = (text: string): number =>
    text.length > 0 ? Math.max(1, Math.ceil(text.length / 4)) : 0;
  return {
    inputTokens: estimate(inputText),
    outputTokens: estimate(outputText),
    source: "estimated",
  };
}

/** Prompt text with {{name}} placeholders substituted from fixtures. */
export interface RenderedPrompt {
  system?: string;
  user: string;
}

/**
 * Render a case prompt: replace {{name}} in system/user from the case's
 * fixtures, with `extraFixtures` taking precedence. Unknown placeholders
 * are left untouched.
 */
export function renderPrompt(
  caseDef: BenchmarkCase,
  extraFixtures?: Record<string, string>,
): RenderedPrompt {
  const fixtures: Record<string, string> = {
    ...(caseDef.fixtures ?? {}),
    ...(extraFixtures ?? {}),
  };
  const render = (template: string): string =>
    template.replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (whole, name: string) =>
      name in fixtures ? (fixtures[name] as string) : whole,
    );
  const rendered: RenderedPrompt = { user: render(caseDef.prompt.user) };
  if (caseDef.prompt.system !== undefined) {
    rendered.system = render(caseDef.prompt.system);
  }
  return rendered;
}

/** Options for a benchmark run. */
export interface RunOptions {
  cases: BenchmarkCase[];
  targets: RunTarget[];
  /** Fallback repeat count when a case does not override it. Default 1. */
  repeats?: number;
  /** Max simultaneous streams. Default 4. */
  concurrency?: number;
  temperature?: number;
  maxTokens?: number;
  codeTest?: CodeTestRunner;
  /** Called as each result completes (completion order). */
  onResult?: (r: CaseResult) => void;
  /** Aborting stops scheduling new tasks; running streams receive it. */
  signal?: AbortSignal;
  /**
   * Resolve a provider id to an adapter. Defaults to the registry's
   * `getProvider`; tests inject fakes through here.
   */
  providerResolver?: (id: string) => ProviderAdapter | undefined;
}

/** Percentile with linear interpolation over an ascending-sorted list. */
function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0] as number;
  const rank = p * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo] as number;
  const frac = rank - lo;
  const loVal = sorted[lo] as number;
  const hiVal = sorted[hi] as number;
  return loVal + (hiVal - loVal) * frac;
}

/** Summarize results overall and per provider+model, best pass rate first. */
export function summarize(results: CaseResult[]): RunSummary {
  const groups = new Map<string, CaseResult[]>();
  for (const r of results) {
    const key = `${r.provider}\\u0000${r.model}`;
    const bucket = groups.get(key);
    if (bucket) bucket.push(r);
    else groups.set(key, [r]);
  }

  const byModel: ModelSummary[] = [...groups.values()].map((rows) => {
    const ttfts = rows
      .map((r) => r.ttftMs)
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);
    const first = rows[0] as CaseResult;
    return {
      provider: first.provider,
      model: first.model,
      cases: rows.length,
      passRate: rows.filter((r) => r.pass).length / rows.length,
      avgScore: rows.reduce((sum, r) => sum + r.score, 0) / rows.length,
      ttftP50Ms: percentile(ttfts, 0.5),
      ttftP95Ms: percentile(ttfts, 0.95),
      avgTotalMs: rows.reduce((sum, r) => sum + r.totalMs, 0) / rows.length,
      totalCostUsd: rows.reduce((sum, r) => sum + r.costUsd, 0),
      totalTokens: rows.reduce(
        (sum, r) => sum + r.usage.inputTokens + r.usage.outputTokens,
        0,
      ),
    };
  });

  byModel.sort(
    (a, b) =>
      b.passRate - a.passRate ||
      b.avgScore - a.avgScore ||
      a.provider.localeCompare(b.provider) ||
      a.model.localeCompare(b.model),
  );

  const totalCostUsd = results.reduce((sum, r) => sum + r.costUsd, 0);
  return {
    totalCases: results.length,
    passRate:
      results.length === 0
        ? 0
        : results.filter((r) => r.pass).length / results.length,
    totalCostUsd,
    byModel,
  };
}

/** Short unique-ish run identifier: timestamp base36 + random suffix. */
export function makeRunId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

interface Task {
  caseDef: BenchmarkCase;
  target: RunTarget;
  repeat: number;
}

/** Execute one case/target/repeat task end to end. */
async function runTask(
  opts: RunOptions,
  resolver: (id: string) => ProviderAdapter | undefined,
  task: Task,
): Promise<CaseResult> {
  const { caseDef, target, repeat } = task;
  const startedAt = new Date().toISOString();
  const base = {
    caseId: caseDef.id,
    suite: caseDef.suite,
    provider: target.provider,
    model: target.model,
    repeat,
    startedAt,
  };

  const provider = resolver(target.provider);
  if (!provider) {
    return {
      ...base,
      ttftMs: null,
      totalMs: 0,
      output: "",
      usage: emptyUsage(),
      costUsd: 0,
      pass: false,
      score: 0,
      details: [`unknown provider: ${target.provider}`],
      formatMode: "none" as FormatMode,
      error: "unknown provider",
    };
  }

  const rendered = renderPrompt(caseDef);
  let system = rendered.system;
  let formatMode: FormatMode = "none";

  const req: ChatRequest = {
    user: rendered.user,
    temperature: opts.temperature ?? 0,
    maxTokens: opts.maxTokens,
  };

  if (caseDef.validator.type === "json_schema" && caseDef.schema) {
    if (provider.nativeJsonSchema) {
      req.jsonSchema = {
        name: "response",
        schema: caseDef.schema,
        strict: caseDef.validator.strict,
      };
      formatMode = "native";
    } else {
      system = `${system ?? ""}\n\nRespond with ONLY a JSON object matching this JSON Schema (no markdown fences, no commentary):\n${JSON.stringify(caseDef.schema)}`;
      formatMode = "prompted";
    }
  }
  if (system) req.system = system;

  let output = "";
  let ttftMs: number | null = null;
  let providerUsage: TokenUsage | undefined;
  let errorMsg: string | undefined;

  const t0 = performance.now();
  try {
    const stream = provider.stream(
      target.model,
      req,
      opts.signal ?? new AbortController().signal,
    );
    for await (const event of stream) {
      if (event.type === "delta") {
        if (event.text.length > 0) {
          if (ttftMs === null) ttftMs = performance.now() - t0;
          output += event.text;
        }
      } else if (event.type === "usage") {
        providerUsage = event.usage;
      } else if (event.type === "error") {
        errorMsg = event.message;
        break;
      } else {
        break; // done
      }
    }
  } catch (err) {
    errorMsg = err instanceof Error ? err.message : String(err);
  }
  const totalMs = performance.now() - t0;

  const usage =
    providerUsage ?? estimateUsage(`${req.system ?? ""}${req.user}`, output);
  const modelInfo = provider.models.find((m) => m.id === target.model);
  const costUsd = computeCost(
    modelInfo?.pricing ?? { inputPer1M: 0, outputPer1M: 0 },
    usage,
  );

  let pass = false;
  let score = 0;
  let details: string[];
  if (errorMsg !== undefined && output.length === 0) {
    details = [errorMsg];
  } else {
    try {
      const vr = await validateOutput(caseDef, output, opts.codeTest);
      pass = vr.pass;
      score = vr.score;
      details = vr.details;
    } catch (err) {
      details = [
        `validator error: ${err instanceof Error ? err.message : String(err)}`,
      ];
    }
  }

  const result: CaseResult = {
    ...base,
    ttftMs,
    totalMs,
    output,
    usage,
    costUsd,
    pass,
    score,
    details,
    formatMode,
  };
  if (errorMsg !== undefined) result.error = errorMsg;
  return result;
}

/**
 * Run all cases across all targets with a simple worker pool.
 * Results are returned in task order (case, then target, then repeat 1..n);
 * `onResult` fires in completion order.
 */
export async function runCases(opts: RunOptions): Promise<CaseResult[]> {
  const resolver =
    opts.providerResolver ?? ((id: string) => getProvider(id));
  const concurrency = Math.max(1, opts.concurrency ?? 4);

  const tasks: Task[] = [];
  for (const caseDef of opts.cases) {
    const repeats = caseDef.repeats ?? opts.repeats ?? 1;
    for (const target of opts.targets) {
      for (let repeat = 1; repeat <= repeats; repeat++) {
        tasks.push({ caseDef, target, repeat });
      }
    }
  }

  const results: (CaseResult | undefined)[] = new Array(tasks.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    for (;;) {
      if (opts.signal?.aborted) return;
      const index = cursor++;
      const task = tasks[index];
      if (!task) return;
      const result = await runTask(opts, resolver, task);
      results[index] = result;
      opts.onResult?.(result);
    }
  }

  const workerCount = Math.min(concurrency, tasks.length);
  await Promise.all(
    Array.from({ length: workerCount }, () => worker()),
  );

  return results.filter((r): r is CaseResult => r !== undefined);
}
