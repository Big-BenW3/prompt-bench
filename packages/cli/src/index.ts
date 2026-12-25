#!/usr/bin/env node
/**
 * promptbench CLI — local LLM benchmark runner.
 *
 * Commands:
 *   status                  providers + configuration state
 *   list [--json]           benchmark suites with case counts
 *   run --suite <id,...>    execute benchmarks against provider/models
 *   runs [--limit N]        list stored runs
 *
 * Hand-rolled argument parsing (no dependencies). Talks to the `harness`
 * package (providers, runner, store, benchmark loading, exporters) and the
 * `sandbox` package (code execution for code_test cases).
 *
 * Exit codes: 0 success (even when benchmarks fail — that's data, not an
 * error), 2 usage errors (bad flags, unknown suite/case), 1 runtime errors.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import {
  findBenchmarksDir,
  getProvider,
  loadBenchmarks,
  makeRunId,
  openStore,
  providers,
  runCases,
  runToCsv,
  runToMarkdown,
  summarize,
} from "harness";
import { runCodeTest } from "sandbox";
import type {
  BenchmarkCase,
  CaseResult,
  ModelSummary,
  RunSummary,
  RunTarget,
  StoredRun,
  Suite,
} from "harness";

// Best effort: make sure ✓/✗ survive Windows consoles set to a legacy codepage.
try {
  process.stdout.setEncoding("utf8");
  process.stderr.setEncoding("utf8");
} catch {
  // ignore — plain ASCII fallbacks below still work
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

class CliError extends Error {
  constructor(
    message: string,
    readonly exitCode: 1 | 2,
  ) {
    super(message);
    this.name = "CliError";
  }
}

const usageError = (message: string): CliError => new CliError(message, 2);
const runtimeError = (message: string): CliError => new CliError(message, 1);

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

// ---------------------------------------------------------------------------
// Harness API surface, accessed defensively.
//
// The harness is developed in parallel; its documented exports are:
//   runCases, summarize, makeRunId, openStore, loadBenchmarks,
//   findBenchmarksDir, runToMarkdown, runToCsv, providers, getProvider
// We call them through `unknown`-typed aliases and normalize whatever comes
// back (array vs {results}, sync vs async, saveRun vs save, ...) so minor
// shape differences in the store/registry don't break the CLI.
// ---------------------------------------------------------------------------

type AnyFn = (...args: any[]) => unknown;

interface RunCasesOptionsLike {
  cases: BenchmarkCase[];
  targets: RunTarget[];
  repeats?: number;
  concurrency?: number;
  codeTest: unknown;
  onResult?: (result: CaseResult) => void;
}

const runCasesFn = runCases as unknown as (opts: RunCasesOptionsLike) => Promise<unknown> | unknown;
const summarizeFn = summarize as unknown as (results: CaseResult[]) => Promise<unknown> | unknown;
const makeRunIdFn = makeRunId as unknown as () => Promise<unknown> | unknown;
const openStoreFn = openStore as unknown as () => Promise<unknown> | unknown;
const loadBenchmarksFn = loadBenchmarks as unknown as (dir?: string) => Promise<unknown> | unknown;
const findBenchmarksDirFn = findBenchmarksDir as unknown as () => Promise<unknown> | unknown;
const runToMarkdownFn = runToMarkdown as unknown as (run: StoredRun) => Promise<unknown> | unknown;
const runToCsvFn = runToCsv as unknown as (run: StoredRun) => Promise<unknown> | unknown;
const getProviderFn = getProvider as unknown as (id: string) => unknown;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

function strField(rec: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = rec[key];
    if (typeof value === "string" && value.trim() !== "") return value;
  }
  return undefined;
}

function boolField(rec: Record<string, unknown>, keys: string[]): boolean | undefined {
  for (const key of keys) {
    const value = rec[key];
    if (typeof value === "boolean") return value;
  }
  return undefined;
}

function strListField(rec: Record<string, unknown>, keys: string[]): string[] {
  const out: string[] = [];
  for (const key of keys) {
    const value = rec[key];
    if (typeof value === "string" && value.trim() !== "") out.push(value);
    else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string" && item.trim() !== "") out.push(item);
      }
    }
  }
  return out;
}

function numField(rec: Record<string, unknown>, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = rec[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Providers (status + default targets)
// ---------------------------------------------------------------------------

interface NormalizedProvider {
  id: string;
  displayName?: string;
  /** Required env var(s), first one is the primary hint. Empty = no key needed. */
  envVars: string[];
  configured: boolean;
  missingEnvVar?: string;
  models: string[];
}

const KNOWN_PROVIDER_ENV_VARS: Record<string, string> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_API_KEY",
  gemini: "GOOGLE_API_KEY",
  googleai: "GOOGLE_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  groq: "GROQ_API_KEY",
  mistral: "MISTRAL_API_KEY",
  xai: "XAI_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
};

const KNOWN_KEY_ENV_VARS = [
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GOOGLE_API_KEY",
  "GEMINI_API_KEY",
  "OPENROUTER_API_KEY",
  "GROQ_API_KEY",
  "MISTRAL_API_KEY",
  "XAI_API_KEY",
  "DEEPSEEK_API_KEY",
];

function normalizeId(id: string): string {
  return id.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function knownEnvVar(id: string): string | undefined {
  const key = normalizeId(id);
  if (key === "mock" || key === "ollama") return undefined;
  return KNOWN_PROVIDER_ENV_VARS[key] ?? `${id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`;
}

function normalizeModelList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === "string" && item.trim() !== "") {
      if (!out.includes(item)) out.push(item);
    } else {
      const rec = asRecord(item);
      if (!rec) continue;
      const modelId = strField(rec, ["id", "model", "modelId", "name"]);
      if (modelId && !out.includes(modelId)) out.push(modelId);
    }
  }
  return out;
}

function modelsFromRecord(rec: Record<string, unknown>): string[] {
  const models = normalizeModelList(rec["models"] ?? rec["modelIds"] ?? rec["modelList"]);
  if (models.length > 0) return models;
  const defaultModel = strField(rec, ["defaultModel", "defaultModelId"]);
  return defaultModel ? [defaultModel] : [];
}

function envVarsFromRecord(rec: Record<string, unknown>): string[] {
  const out = strListField(rec, [
    "envVars",
    "requiredEnvVars",
    "requiredEnvs",
    "apiKeyEnvs",
    "envVariables",
  ]);
  const single = strField(rec, [
    "envVar",
    "apiKeyEnv",
    "apiKeyEnvVar",
    "envKey",
    "requiredEnvVar",
    "keyEnv",
  ]);
  if (single && !out.includes(single)) out.push(single);
  return out;
}

function probeGetProvider(id: string): Record<string, unknown> | undefined {
  try {
    return asRecord(getProviderFn(id));
  } catch {
    return undefined;
  }
}

function normalizeProvider(
  raw: unknown,
  fallbackId?: string,
  allowProbe = true,
): NormalizedProvider | undefined {
  const rec: Record<string, unknown> | undefined =
    typeof raw === "string" ? { id: raw } : asRecord(raw);
  if (!rec) return undefined;

  const id =
    strField(rec, ["id", "provider", "providerId", "name"]) ?? fallbackId;
  if (!id) return undefined;

  const nameField = strField(rec, ["name"]);
  const displayName =
    strField(rec, ["displayName", "display_name", "label"]) ??
    (nameField && nameField !== id ? nameField : undefined);

  // The registry entry may be thin; getProvider(id) may carry the catalog.
  const alt = allowProbe ? probeGetProvider(id) : undefined;

  let models = modelsFromRecord(rec);
  if (models.length === 0 && alt) models = modelsFromRecord(alt);

  let envVars = envVarsFromRecord(rec);
  if (envVars.length === 0 && alt) envVars = envVarsFromRecord(alt);
  if (envVars.length === 0) {
    const known = knownEnvVar(id);
    if (known) envVars = [known];
  }

  const explicit =
    boolField(rec, ["configured", "isConfigured", "isAvailable", "available", "ready"]) ??
    (alt
      ? boolField(alt, ["configured", "isConfigured", "isAvailable", "available", "ready"])
      : undefined);

  const key = normalizeId(id);
  let configured: boolean;
  if (key === "mock") {
    configured = true; // always-available demo provider
  } else if (key === "ollama") {
    configured = explicit ?? true; // local, no API key needed
  } else if (key === "google" || key === "gemini") {
    configured = Boolean(
      process.env["GOOGLE_API_KEY"]?.trim() || process.env["GEMINI_API_KEY"]?.trim(),
    );
  } else if (envVars.length > 0) {
    configured = envVars.every((v) => Boolean(process.env[v]?.trim()));
  } else {
    configured = explicit ?? false;
  }

  const missingEnvVar = configured
    ? undefined
    : envVars.find((v) => !process.env[v]?.trim());

  return { id, displayName, envVars, configured, missingEnvVar, models };
}

function collectProviders(): NormalizedProvider[] {
  const entries: Array<{ raw: unknown; id?: string }> = [];

  const ingest = (value: unknown, depth: number): void => {
    if (Array.isArray(value)) {
      for (const item of value) entries.push({ raw: item });
      return;
    }
    if (value instanceof Map) {
      for (const [k, v] of value.entries()) entries.push({ raw: v, id: String(k) });
      return;
    }
    if (typeof value === "function" && depth === 0) {
      try {
        ingest((value as AnyFn)(), depth + 1);
      } catch {
        // ignore
      }
      return;
    }
    const rec = asRecord(value);
    if (!rec) return;
    if (strField(rec, ["id", "provider", "providerId"]) || "models" in rec) {
      entries.push({ raw: value });
      return;
    }
    for (const [k, v] of Object.entries(rec)) entries.push({ raw: v, id: k });
  };

  ingest(providers as unknown, 0);

  const byId = new Map<string, NormalizedProvider>();
  for (const entry of entries) {
    const normalized = normalizeProvider(entry.raw, entry.id);
    if (!normalized) continue;
    const existing = byId.get(normalized.id);
    if (existing) {
      for (const model of normalized.models) {
        if (!existing.models.includes(model)) existing.models.push(model);
      }
    } else {
      byId.set(normalized.id, normalized);
    }
  }

  // The mock demo provider must always be listed, even if the registry
  // probing above didn't surface it.
  if (!byId.has("mock")) {
    const mock = normalizeProvider({ id: "mock" }, "mock");
    if (mock) byId.set("mock", mock);
  }

  if (byId.size === 0) {
    byId.set("mock", {
      id: "mock",
      envVars: [],
      configured: true,
      models: ["mock-fast"],
    });
  }

  return [...byId.values()];
}

function anyProviderKeySet(): boolean {
  return KNOWN_KEY_ENV_VARS.some((v) => Boolean(process.env[v]?.trim()));
}

const ENV_TIP_LINES = [
  "Tip: no provider API keys found in the environment — only the mock demo provider is available.",
  "Copy .env.example to .env and add your keys, then load them when running, e.g.:",
  "  node --env-file=.env ./dist/index.js status",
  "or export the variables in your shell (Node does not load .env automatically).",
];

function defaultTargets(providerList: NormalizedProvider[]): RunTarget[] {
  const configured = providerList.filter((p) => p.configured);
  const mock =
    configured.find((p) => p.id === "mock") ?? providerList.find((p) => p.id === "mock");
  const mockFallback: RunTarget[] = [
    {
      provider: "mock",
      model:
        mock && mock.models.includes("mock-fast")
          ? "mock-fast"
          : (mock?.models[0] ?? "mock-fast"),
    },
  ];

  const keyed = configured.filter((p) => {
    const key = normalizeId(p.id);
    return key !== "mock" && key !== "ollama";
  });

  // No real provider keys configured -> deterministic mock demo target.
  if (keyed.length === 0) return mockFallback;

  const targets: RunTarget[] = [];
  for (const provider of configured) {
    if (provider.models.length === 0) {
      process.stderr.write(
        `Warning: provider ${provider.id} is configured but has no known models; skipping it (pass --models ${provider.id}:<model> to target it explicitly).\n`,
      );
      continue;
    }
    for (const model of provider.models) targets.push({ provider: provider.id, model });
  }

  return targets.length > 0 ? targets : mockFallback;
}

// ---------------------------------------------------------------------------
// Benchmark loading
// ---------------------------------------------------------------------------

function normalizeSuites(loaded: unknown): Suite[] {
  let rawList: unknown[] = [];
  if (Array.isArray(loaded)) {
    rawList = loaded;
  } else if (loaded instanceof Map) {
    rawList = [...loaded.values()];
  } else {
    const rec = asRecord(loaded);
    if (rec) {
      if (Array.isArray(rec["suites"])) rawList = rec["suites"] as unknown[];
      else {
        rawList = Object.values(rec).filter((v) => {
          const r = asRecord(v);
          return r !== undefined && Array.isArray(r["cases"]);
        });
      }
    }
  }

  const suites: Suite[] = [];
  for (const item of rawList) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = strField(rec, ["id", "suite", "name"]);
    if (!id) continue;
    const cases = Array.isArray(rec["cases"]) ? (rec["cases"] as BenchmarkCase[]) : [];
    suites.push({
      id,
      title: strField(rec, ["title"]) ?? id,
      description: strField(rec, ["description"]) ?? "",
      metric: strField(rec, ["metric"]) ?? "",
      cases,
    });
  }
  return suites;
}

async function loadSuites(): Promise<Suite[]> {
  let dir: unknown;
  try {
    dir = await findBenchmarksDirFn();
  } catch (err) {
    throw runtimeError(`Failed to locate benchmarks directory: ${errorMessage(err)}`);
  }
  const dirStr = typeof dir === "string" ? dir : undefined;

  let loaded: unknown;
  try {
    loaded = await loadBenchmarksFn(dirStr);
  } catch (err) {
    throw runtimeError(
      `Failed to load benchmarks${dirStr ? ` from ${dirStr}` : ""}: ${errorMessage(err)}`,
    );
  }
  return normalizeSuites(loaded);
}

// ---------------------------------------------------------------------------
// Store (openStore)
// ---------------------------------------------------------------------------

const STORE_SAVE_METHODS = [
  "saveRun",
  "save",
  "putRun",
  "insertRun",
  "addRun",
  "createRun",
  "storeRun",
  "persistRun",
];
const STORE_LIST_METHODS = ["listRuns", "list", "getRuns", "allRuns", "findRuns"];

async function saveToStore(run: StoredRun): Promise<void> {
  const store: unknown = await openStoreFn();
  if (store instanceof Map) {
    store.set(run.id, run);
    return;
  }
  const rec = asRecord(store);
  if (rec) {
    for (const name of STORE_SAVE_METHODS) {
      const fn = rec[name];
      if (typeof fn === "function") {
        await (fn as AnyFn).call(store, run);
        return;
      }
    }
  }
  throw new Error(
    `openStore() returned a store with no save method (looked for ${STORE_SAVE_METHODS.join(", ")}).`,
  );
}

async function listFromStore(limit?: number): Promise<unknown[]> {
  const store: unknown = await openStoreFn();
  if (store instanceof Map) {
    const all = [...store.values()];
    return limit !== undefined ? all.slice(0, limit) : all;
  }
  const rec = asRecord(store);
  if (!rec) throw new Error("openStore() did not return a usable store.");

  for (const name of STORE_LIST_METHODS) {
    const fn = rec[name];
    if (typeof fn !== "function") continue;
    const callable = fn as AnyFn;
    // Pass the limit only when the method appears to accept an argument and
    // the caller asked for one; otherwise fetch and slice ourselves.
    const result: unknown =
      limit !== undefined && callable.length >= 1
        ? await callable.call(store, limit)
        : await callable.call(store);
    const runs = normalizeRunList(result);
    return limit !== undefined ? runs.slice(0, limit) : runs;
  }
  throw new Error(
    `openStore() returned a store with no list method (looked for ${STORE_LIST_METHODS.join(", ")}).`,
  );
}

function normalizeRunList(result: unknown): unknown[] {
  if (Array.isArray(result)) return result;
  const rec = asRecord(result);
  if (rec) {
    if (Array.isArray(rec["runs"])) return rec["runs"] as unknown[];
    if (Array.isArray(rec["items"])) return rec["items"] as unknown[];
  }
  return [];
}

// ---------------------------------------------------------------------------
// Summary handling (summarize() + local fallback)
// ---------------------------------------------------------------------------

function percentile(sortedAsc: number[], p: number): number | null {
  if (sortedAsc.length === 0) return null;
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1),
  );
  return sortedAsc[idx] ?? null;
}

function computeSummary(results: CaseResult[]): RunSummary {
  const groups = new Map<string, CaseResult[]>();
  for (const r of results) {
    const key = `${r.provider} ${r.model}`;
    const group = groups.get(key);
    if (group) group.push(r);
    else groups.set(key, [r]);
  }

  const byModel: ModelSummary[] = [...groups.values()].map((group) => {
    const first = group[0]!;
    const ttfts = group
      .map((r) => r.ttftMs)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
      .sort((a, b) => a - b);
    return {
      provider: first.provider,
      model: first.model,
      cases: group.length,
      passRate: group.length ? group.filter((r) => r.pass).length / group.length : 0,
      avgScore:
        group.length > 0
          ? group.reduce((sum, r) => sum + (r.score ?? 0), 0) / group.length
          : 0,
      ttftP50Ms: percentile(ttfts, 50),
      ttftP95Ms: percentile(ttfts, 95),
      avgTotalMs:
        group.length > 0
          ? group.reduce((sum, r) => sum + (r.totalMs ?? 0), 0) / group.length
          : 0,
      totalCostUsd: group.reduce((sum, r) => sum + (r.costUsd ?? 0), 0),
      totalTokens: group.reduce(
        (sum, r) =>
          sum +
          (r.usage?.inputTokens ?? 0) +
          (r.usage?.outputTokens ?? 0) +
          (r.usage?.reasoningTokens ?? 0),
        0,
      ),
    };
  });

  return {
    totalCases: results.length,
    passRate: results.length
      ? results.filter((r) => r.pass).length / results.length
      : 0,
    totalCostUsd: results.reduce((sum, r) => sum + (r.costUsd ?? 0), 0),
    byModel,
  };
}

function ensureSummary(raw: unknown, results: CaseResult[]): RunSummary {
  const fallback = computeSummary(results);
  const rec = asRecord(raw);
  if (!rec) return fallback;

  const byModelRaw = rec["byModel"];
  if (!Array.isArray(byModelRaw)) return fallback;

  const byModel: ModelSummary[] = byModelRaw.map((item) => {
    const r = asRecord(item) ?? {};
    return {
      provider: strField(r, ["provider"]) ?? "unknown",
      model: strField(r, ["model"]) ?? "unknown",
      cases: numField(r, ["cases", "totalCases", "count"]) ?? 0,
      passRate: numField(r, ["passRate"]) ?? 0,
      avgScore: numField(r, ["avgScore", "score"]) ?? 0,
      ttftP50Ms: numField(r, ["ttftP50Ms", "ttftP50"]) ?? null,
      ttftP95Ms: numField(r, ["ttftP95Ms", "ttftP95"]) ?? null,
      avgTotalMs: numField(r, ["avgTotalMs"]) ?? 0,
      totalCostUsd: numField(r, ["totalCostUsd", "totalCost"]) ?? 0,
      totalTokens: numField(r, ["totalTokens"]) ?? 0,
    };
  });

  return {
    totalCases: numField(rec, ["totalCases", "total", "cases"]) ?? fallback.totalCases,
    passRate: numField(rec, ["passRate"]) ?? fallback.passRate,
    totalCostUsd: numField(rec, ["totalCostUsd", "totalCost"]) ?? fallback.totalCostUsd,
    byModel,
  };
}

async function normalizeRunId(raw: unknown): Promise<string> {
  const value = await raw;
  if (typeof value === "string" && value.trim() !== "") return value;
  const rec = asRecord(value);
  const id = rec ? strField(rec, ["id", "runId"]) : undefined;
  if (id) return id;
  return `run-${Date.now().toString(36)}`;
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function formatUsd(value: number | undefined | null): string {
  const v = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return `$${v.toFixed(6)}`;
}

function formatMs(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return `${Math.round(value)}ms`;
}

/** passRate may be a 0..1 fraction (expected) or an already-percent value. */
function formatPassRate(rate: number | undefined | null): string {
  if (typeof rate !== "number" || !Number.isFinite(rate)) return "-";
  const pct = rate > 1 ? rate : rate * 100;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
}

function truncate(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function renderTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((header, i) =>
    Math.max(header.length, ...rows.map((row) => (row[i] ?? "").length)),
  );
  const line = (cells: string[]): string =>
    cells.map((cell, i) => cell.padEnd(widths[i] ?? 0)).join("  ").trimEnd();
  return [
    line(headers),
    widths.map((w) => "-".repeat(w)).join("  "),
    ...rows.map(line),
  ].join("\n");
}

function formatResultLine(result: CaseResult): string {
  const mark = result.pass ? "✓" : "✗";
  const casePath = result.caseId.startsWith(`${result.suite}/`)
    ? result.caseId
    : `${result.suite}/${result.caseId}`;
  const ttft =
    typeof result.ttftMs === "number" && Number.isFinite(result.ttftMs)
      ? `${Math.round(result.ttftMs)}ms`
      : "-";
  let line = `${mark} ${casePath} ${result.provider}/${result.model} ttft=${ttft} ${formatUsd(result.costUsd)}`;
  if (result.error) line += ` (${truncate(result.error, 80)})`;
  return line;
}

// ---------------------------------------------------------------------------
// Argument parsing (hand-rolled, no dependencies)
// ---------------------------------------------------------------------------

interface ParsedArgs {
  positionals: string[];
  /** flag name -> value (true for boolean flags) */
  flags: Map<string, string | true>;
}

const BOOLEAN_FLAGS = new Set(["json", "no-store", "help"]);

const FLAG_ALIASES: Record<string, string> = {
  suite: "suite",
  suites: "suite",
  case: "cases",
  cases: "cases",
  model: "models",
  models: "models",
  repeat: "repeats",
  repeats: "repeats",
  concurrency: "concurrency",
  export: "export",
  out: "export",
  output: "export",
  limit: "limit",
  max: "limit",
  json: "json",
  "no-store": "no-store",
  noStore: "no-store",
  help: "help",
};

function canonicalFlag(name: string): string {
  return FLAG_ALIASES[name] ?? name;
}

function parseArgs(tokens: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string | true>();
  let atEndOfOptions = false;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (atEndOfOptions) {
      positionals.push(token);
      continue;
    }
    if (token === "--") {
      atEndOfOptions = true;
      continue;
    }
    if (token === "-h") {
      flags.set("help", true);
      continue;
    }
    if (token.startsWith("--") && token.length > 2) {
      const body = token.slice(2);
      const eq = body.indexOf("=");
      const name = canonicalFlag(eq >= 0 ? body.slice(0, eq) : body);
      const inlineValue = eq >= 0 ? body.slice(eq + 1) : undefined;

      if (BOOLEAN_FLAGS.has(name)) {
        flags.set(name, inlineValue !== undefined ? inlineValue : true);
        continue;
      }
      if (inlineValue !== undefined) {
        flags.set(name, inlineValue);
        continue;
      }
      const next = tokens[i + 1];
      if (next === undefined || (next.startsWith("-") && next !== "-")) {
        throw usageError(`--${name} requires a value`);
      }
      flags.set(name, next);
      i++;
      continue;
    }
    if (token.startsWith("-") && token.length > 1) {
      throw usageError(`Unknown option: ${token}`);
    }
    positionals.push(token);
  }

  return { positionals, flags };
}

function assertAllowedFlags(parsed: ParsedArgs, allowed: string[]): void {
  for (const name of parsed.flags.keys()) {
    if (!allowed.includes(name)) {
      throw usageError(
        `Unknown option: --${name}\nRun 'promptbench --help' for usage.`,
      );
    }
  }
}

function wantsHelp(parsed: ParsedArgs): boolean {
  return parsed.flags.get("help") === true || parsed.flags.get("help") === "true";
}

function getStringFlag(parsed: ParsedArgs, name: string): string | undefined {
  const value = parsed.flags.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function getBoolFlag(parsed: ParsedArgs, name: string): boolean {
  const value = parsed.flags.get(name);
  return value === true || value === "true";
}

function getPositiveIntFlag(parsed: ParsedArgs, name: string): number | undefined {
  const raw = getStringFlag(parsed, name);
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw)) {
    throw usageError(`--${name} must be a positive integer, got "${raw}"`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw usageError(`--${name} must be a positive integer, got "${raw}"`);
  }
  return value;
}

function splitCsv(value: string): string[] {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

// ---------------------------------------------------------------------------
// Usage text
// ---------------------------------------------------------------------------

const USAGE = `promptbench — local LLM benchmark CLI

Usage:
  promptbench <command> [options]

Commands:
  status                    Show providers and whether API keys are configured
  list [--json]             List benchmark suites and case counts
  run --suite <id[,id...]> [options]
                            Run benchmarks against provider/model targets
  runs [--limit N]          List stored runs
  --help                    Show this help

Run options:
  --suite <id[,id...]>      Suite(s) to run (required unless given positionally)
  --cases <id1,id2>         Only run these case ids (full case id)
  --models <p:m[,p:m...]>   Targets as provider:model (default: all models of
                            all configured providers, or mock:mock-fast)
  --repeats N               Repeats per case (default 1; per-case override wins)
  --concurrency N           Max cases in flight at once
  --export <path>           Write the run report (.md, or .csv by extension)
  --no-store                Do not save the run to the local store

Examples:
  promptbench status
  promptbench list
  promptbench run --suite json-schema --models mock:mock-fast
  promptbench run --suite json-schema,latency --repeats 3 --export report.md
  promptbench runs --limit 5

Tip: Node does not load .env automatically. Copy .env.example to .env, add
your provider keys, and load them with: node --env-file=.env <cli> ...`;

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

function cmdStatus(parsed: ParsedArgs): number {
  assertAllowedFlags(parsed, ["json", "help"]);
  if (parsed.positionals.length > 0) {
    throw usageError(`Unexpected argument: ${parsed.positionals[0]}`);
  }
  if (wantsHelp(parsed)) {
    console.log(USAGE);
    return 0;
  }

  const providerList = collectProviders();

  if (getBoolFlag(parsed, "json")) {
    console.log(
      JSON.stringify(
        providerList.map((p) => ({
          id: p.id,
          displayName: p.displayName,
          configured: p.configured,
          envVar: p.envVars[0],
          missingEnvVar: p.missingEnvVar,
          models: p.models,
          modelCount: p.models.length,
        })),
        null,
        2,
      ),
    );
    return 0;
  }

  const rows = providerList.map((p) => {
    const key = normalizeId(p.id);
    let envNote: string;
    if (key === "mock") envNote = "(always available — demo provider)";
    else if (key === "ollama") envNote = p.envVars[0] ?? "(local, no API key needed)";
    else if (p.configured) envNote = p.envVars[0] ?? "—";
    else envNote = p.missingEnvVar ? `${p.missingEnvVar} not set` : "—";

    return [
      p.id,
      p.configured ? "✓ configured" : "✗ not configured",
      String(p.models.length),
      envNote,
    ];
  });

  console.log(renderTable(["Provider", "Status", "Models", "Env var"], rows));

  if (!anyProviderKeySet()) {
    console.log("");
    for (const line of ENV_TIP_LINES) console.log(line);
  }
  return 0;
}

async function cmdList(parsed: ParsedArgs): Promise<number> {
  assertAllowedFlags(parsed, ["json", "help"]);
  if (parsed.positionals.length > 0) {
    throw usageError(`Unexpected argument: ${parsed.positionals[0]}`);
  }
  if (wantsHelp(parsed)) {
    console.log(USAGE);
    return 0;
  }

  const suites = await loadSuites();
  if (suites.length === 0) {
    throw runtimeError(
      "No benchmark suites found. Check that the benchmarks directory exists (BENCHMARKS_DIR).",
    );
  }

  if (getBoolFlag(parsed, "json")) {
    console.log(
      JSON.stringify(
        suites.map((suite) => ({
          id: suite.id,
          title: suite.title,
          description: suite.description,
          metric: suite.metric,
          caseCount: suite.cases.length,
          caseIds: suite.cases.map((c) => c.id),
          cases: suite.cases.map((c) => ({
            id: c.id,
            suite: c.suite,
            version: c.version,
            difficulty: c.difficulty,
          })),
        })),
        null,
        2,
      ),
    );
    return 0;
  }

  const idWidth = Math.max(...suites.map((s) => s.id.length), "Suite".length);
  console.log(`Available suites (${suites.length}):`);
  for (const suite of suites) {
    const count = `${suite.cases.length} case${suite.cases.length === 1 ? "" : "s"}`;
    console.log(`  ${suite.id.padEnd(idWidth)}  ${count.padEnd(9)}  ${suite.title}`);
    if (suite.description) console.log(`  ${" ".repeat(idWidth)}  ${" ".repeat(9)}  ${suite.description}`);
  }
  return 0;
}

function parseModelsSpec(
  spec: string,
  providerList: NormalizedProvider[],
): RunTarget[] {
  const entries = splitCsv(spec);
  if (entries.length === 0) {
    throw usageError(`--models requires at least one provider:model target`);
  }
  const byId = new Map(providerList.map((p) => [p.id, p]));
  const targets: RunTarget[] = [];

  for (const entry of entries) {
    const colon = entry.indexOf(":");
    const provider = colon > 0 ? entry.slice(0, colon).trim() : "";
    const model = colon > 0 ? entry.slice(colon + 1).trim() : "";
    if (!provider || !model) {
      throw usageError(
        `Invalid --models entry "${entry}" (expected provider:model, e.g. openai:gpt-4o-mini)`,
      );
    }

    const known = byId.get(provider);
    if (!known) {
      process.stderr.write(
        `Warning: unknown provider "${provider}" in --models; continuing anyway.\n`,
      );
    } else {
      if (!known.configured) {
        const missing = known.missingEnvVar ?? known.envVars[0];
        process.stderr.write(
          `Warning: provider ${provider} is not configured${missing ? ` (missing ${missing})` : ""}; its cases may error.\n`,
        );
      }
      if (known.models.length > 0 && !known.models.includes(model)) {
        process.stderr.write(
          `Warning: model ${model} is not in the known catalog for provider ${provider}; continuing anyway.\n`,
        );
      }
    }

    targets.push({ provider, model });
  }
  return targets;
}

async function cmdRun(parsed: ParsedArgs): Promise<number> {
  assertAllowedFlags(parsed, [
    "suite",
    "cases",
    "models",
    "repeats",
    "concurrency",
    "export",
    "no-store",
    "help",
  ]);
  if (wantsHelp(parsed)) {
    console.log(USAGE);
    return 0;
  }

  const repeats = getPositiveIntFlag(parsed, "repeats");
  const concurrency = getPositiveIntFlag(parsed, "concurrency");
  const exportPath = getStringFlag(parsed, "export");
  const noStore = getBoolFlag(parsed, "no-store");

  // --- suites ---------------------------------------------------------------
  const suiteIds = splitCsv(getStringFlag(parsed, "suite") ?? "");
  for (const positional of parsed.positionals) suiteIds.push(...splitCsv(positional));
  const uniqueSuiteIds = [...new Set(suiteIds)];

  if (uniqueSuiteIds.length === 0) {
    throw usageError(
      "run requires --suite <id[,id...]> (see 'promptbench list' for available suites)",
    );
  }

  const suites = await loadSuites();
  const suitesById = new Map(suites.map((s) => [s.id, s]));
  const availableSuiteIds = suites.map((s) => s.id);
  const unknownSuiteIds = uniqueSuiteIds.filter((id) => !suitesById.has(id));
  if (unknownSuiteIds.length > 0) {
    throw usageError(
      `Unknown suite${unknownSuiteIds.length === 1 ? "" : "s"}: ${unknownSuiteIds.join(", ")}. ` +
        `Available suites: ${availableSuiteIds.join(", ") || "(none found)"}`,
    );
  }
  const selectedSuites = uniqueSuiteIds.map((id) => suitesById.get(id)!);

  // --- cases ----------------------------------------------------------------
  let cases: BenchmarkCase[] = selectedSuites.flatMap((s) => s.cases);

  const casesSpec = getStringFlag(parsed, "cases");
  if (casesSpec !== undefined) {
    const wanted = splitCsv(casesSpec);
    if (wanted.length === 0) throw usageError(`--cases requires at least one case id`);
    const wantedSet = new Set(wanted);
    const matchedIds = new Set(cases.filter((c) => wantedSet.has(c.id)).map((c) => c.id));
    const unknownCaseIds = wanted.filter((id) => !matchedIds.has(id));

    if (matchedIds.size === 0) {
      throw usageError(
        `Unknown case${wanted.length === 1 ? "" : "s"}: ${wanted.join(", ")}. ` +
          `Available case ids: ${cases.map((c) => c.id).join(", ") || "(none)"}`,
      );
    }
    if (unknownCaseIds.length > 0) {
      process.stderr.write(
        `Warning: unknown case id(s) ignored: ${unknownCaseIds.join(", ")}\n`,
      );
    }
    cases = cases.filter((c) => wantedSet.has(c.id));
  }

  if (cases.length === 0) {
    throw usageError(
      `No cases selected for suite(s): ${uniqueSuiteIds.join(", ")} (suites contain no cases, or --cases filtered everything out)`,
    );
  }

  // --- targets ---------------------------------------------------------------
  const providerList = collectProviders();
  const modelsSpec = getStringFlag(parsed, "models");
  let targets: RunTarget[];
  let usedDefaultTargets = false;
  if (modelsSpec !== undefined) {
    targets = parseModelsSpec(modelsSpec, providerList);
  } else {
    targets = defaultTargets(providerList);
    usedDefaultTargets = true;
  }

  if (targets.length > 12) {
    process.stderr.write(
      `Warning: ${targets.length} targets selected (>12). This run may take a while and incur cost — use --models to limit targets.\n`,
    );
  }

  if (usedDefaultTargets && targets.length === 1 && targets[0]!.provider === "mock" && !anyProviderKeySet()) {
    for (const line of ENV_TIP_LINES) process.stderr.write(`${line}\n`);
  }

  // --- execute ----------------------------------------------------------------
  const effectiveRepeats = repeats ?? 1;
  const total = cases.reduce((sum, c) => sum + (c.repeats ?? effectiveRepeats), 0) * targets.length;
  const collected: CaseResult[] = [];
  let done = 0;

  let returned: unknown;
  try {
    returned = await runCasesFn({
      cases,
      targets,
      ...(repeats !== undefined ? { repeats } : {}),
      ...(concurrency !== undefined ? { concurrency } : {}),
      codeTest: runCodeTest,
      onResult: (result: CaseResult) => {
        collected.push(result);
        done++;
        console.log(formatResultLine(result));
        if (total > 0) process.stderr.write(`\r${done}/${total}`);
      },
    });
  } finally {
    if (total > 0) process.stderr.write("\n");
  }

  // runCases may return the results, an object wrapping them, or nothing
  // (results then arrive via onResult) — take whichever actually has data.
  let results: CaseResult[];
  const returnedRec = asRecord(returned);
  if (Array.isArray(returned) && returned.length > 0) {
    results = returned as CaseResult[];
  } else if (returnedRec && Array.isArray(returnedRec["results"]) && (returnedRec["results"] as unknown[]).length > 0) {
    results = returnedRec["results"] as CaseResult[];
  } else if (collected.length > 0) {
    results = collected;
  } else if (Array.isArray(returned)) {
    results = returned as CaseResult[];
  } else if (returnedRec && Array.isArray(returnedRec["results"])) {
    results = returnedRec["results"] as CaseResult[];
  } else {
    results = collected;
  }

  // --- build + persist the StoredRun -----------------------------------------
  const summary = ensureSummary(await summarizeFn(results), results);
  const run: StoredRun = {
    id: await normalizeRunId(makeRunIdFn()),
    createdAt: new Date().toISOString(),
    label: uniqueSuiteIds.join(","),
    targets,
    suites: selectedSuites.map((s) => `${s.id}@${s.cases[0]?.version ?? "1.0.0"}`),
    results,
    summary,
  };

  // --- summary table ------------------------------------------------------------
  const passed = results.filter((r) => r.pass).length;
  console.log("");
  console.log(
    `Summary: ${passed}/${results.length} passed (${formatPassRate(
      results.length ? passed / results.length : 0,
    )}) · total cost ${formatUsd(summary.totalCostUsd)} · targets ${targets.length} · cases ${cases.length}`,
  );
  if (summary.byModel.length > 0) {
    const rows = summary.byModel.map((m) => [
      `${m.provider}/${m.model}`,
      String(m.cases),
      formatPassRate(m.passRate),
      formatMs(m.ttftP50Ms),
      formatMs(m.ttftP95Ms),
      formatUsd(m.totalCostUsd),
    ]);
    console.log(
      renderTable(["Model", "Cases", "Pass rate", "TTFT p50", "TTFT p95", "Total cost"], rows),
    );
  } else {
    console.log("No per-model results.");
  }

  const failures: string[] = [];

  // --- export ---------------------------------------------------------------------
  if (exportPath !== undefined) {
    try {
      const isCsv = /\.csv$/i.test(exportPath);
      const content = String((await (isCsv ? runToCsvFn(run) : runToMarkdownFn(run))) ?? "");
      const dir = dirname(exportPath);
      if (dir && dir !== ".") mkdirSync(dir, { recursive: true });
      writeFileSync(exportPath, content, "utf8");
      console.log(`Exported results to ${exportPath}`);
    } catch (err) {
      failures.push(`failed to export to ${exportPath}: ${errorMessage(err)}`);
    }
  }

  // --- store ----------------------------------------------------------------------
  if (!noStore) {
    try {
      await saveToStore(run);
      console.log(`Saved run ${run.id} to the local store.`);
    } catch (err) {
      failures.push(`failed to save run to the local store: ${errorMessage(err)}`);
    }
  }

  console.log(`Run ID: ${run.id}`);
  if (noStore) console.log("This run was not stored (--no-store).");
  console.log("Open the web UI to view this run in detail (start it with `npm run dev:web`).");

  if (failures.length > 0) throw runtimeError(failures.join("; "));
  return 0;
}

async function cmdRuns(parsed: ParsedArgs): Promise<number> {
  assertAllowedFlags(parsed, ["limit", "help"]);
  if (parsed.positionals.length > 0) {
    throw usageError(`Unexpected argument: ${parsed.positionals[0]}`);
  }
  if (wantsHelp(parsed)) {
    console.log(USAGE);
    return 0;
  }

  const limit = getPositiveIntFlag(parsed, "limit");

  let rawRuns: unknown[];
  try {
    rawRuns = await listFromStore(limit);
  } catch (err) {
    throw runtimeError(`Failed to list stored runs: ${errorMessage(err)}`);
  }

  if (rawRuns.length === 0) {
    console.log("No runs stored yet. Run a benchmark first, e.g.:");
    console.log("  promptbench run --suite <id> --models mock:mock-fast");
    return 0;
  }

  const rows = rawRuns.map((item) => {
    const rec = asRecord(item) ?? {};
    const id = strField(rec, ["id", "runId"]) ?? "-";
    const createdAt =
      strField(rec, ["createdAt", "date", "startedAt"]) ?? "";
    const date = createdAt ? createdAt.slice(0, 19).replace("T", " ") : "-";

    const summaryRec = asRecord(rec["summary"]) ?? {};
    const resultsArr = Array.isArray(rec["results"]) ? (rec["results"] as CaseResult[]) : [];
    const passRate =
      numField(summaryRec, ["passRate"]) ??
      // store.listRuns() returns flat RunMeta with passRate at the top level
      numField(rec, ["passRate"]) ??
      (resultsArr.length
        ? resultsArr.filter((r) => r.pass).length / resultsArr.length
        : undefined);
    const cost =
      numField(summaryRec, ["totalCostUsd", "totalCost"]) ??
      resultsArr.reduce((sum, r) => sum + (r.costUsd ?? 0), 0);

    const label =
      strField(rec, ["label"]) ??
      (Array.isArray(rec["suites"]) ? (rec["suites"] as string[]).join(",") : "");

    return [id, date, label, formatPassRate(passRate), formatUsd(cost)];
  });

  console.log(renderTable(["Run ID", "Date", "Label", "Pass rate", "Cost"], rows));
  return 0;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  if (argv.length === 0) {
    console.log(USAGE);
    return 0;
  }

  const [command, ...rest] = argv;

  if (command === "--help" || command === "-h" || command === "help") {
    console.log(USAGE);
    return 0;
  }
  if (command!.startsWith("-")) {
    throw usageError(`Unknown option: ${command}\n\n${USAGE}`);
  }

  switch (command) {
    case "status":
      return cmdStatus(parseArgs(rest));
    case "list":
      return await cmdList(parseArgs(rest));
    case "run":
      return await cmdRun(parseArgs(rest));
    case "runs":
      return await cmdRuns(parseArgs(rest));
    default:
      throw usageError(
        `Unknown command: ${command}\n\n${USAGE}`,
      );
  }
}

try {
  process.exitCode = await main();
} catch (err) {
  if (err instanceof CliError) {
    console.error(err.message);
    process.exitCode = err.exitCode;
  } else {
    console.error(`Error: ${errorMessage(err)}`);
    process.exitCode = 1;
  }
}
