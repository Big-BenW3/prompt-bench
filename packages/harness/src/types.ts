/**
 * prompt-bench harness — shared contracts.
 * Every package (web, cli, sandbox) builds against these types. Do not change
 * signatures without updating all consumers.
 */

export type ValidatorType =
  | "exact"
  | "json_schema"
  | "regex"
  | "contains"
  | "numeric_tolerance"
  | "code_test"
  | "latency";

export interface ValidatorDef {
  type: ValidatorType;
  /** json_schema: fail on undeclared extra properties too. */
  strict?: boolean;
  /** exact / contains: expected string (or list of strings for contains-all). */
  expected?: unknown;
  /** regex: pattern string. */
  pattern?: string;
  /** numeric_tolerance: absolute tolerance (default 0.01 relative-ish abs). */
  tolerance?: number;
  /** numeric_tolerance: JSON field to read the number from, if output is JSON. */
  field?: string;
  /** code_test: source language of the model-produced code + harness tests. */
  language?: "python" | "javascript";
  /** code_test: test source appended after the model's code (asserts). */
  tests?: string;
}

export interface BenchmarkCase {
  id: string;
  suite: string;
  version: string;
  difficulty?: "easy" | "medium" | "hard";
  description?: string;
  prompt: {
    system?: string;
    user: string;
  };
  /** Named text substituted into `{{name}}` placeholders in the user prompt. */
  fixtures?: Record<string, string>;
  /** json_schema validator: the schema the output must satisfy. */
  schema?: Record<string, unknown>;
  validator: ValidatorDef;
  /** Per-case repeat override (latency suite uses this). */
  repeats?: number;
  tags?: string[];
}

export interface Suite {
  id: string;
  title: string;
  description: string;
  metric: string;
  cases: BenchmarkCase[];
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens?: number;
  cacheReadTokens?: number;
  source: "provider" | "estimated";
}
export const emptyUsage = (): TokenUsage => ({
  inputTokens: 0,
  outputTokens: 0,
  source: "estimated",
});

export interface ChatRequest {
  system?: string;
  user: string;
  temperature?: number;
  maxTokens?: number;
  /** When set, adapters that support native structured output use it. */
  jsonSchema?: { name: string; schema: Record<string, unknown>; strict?: boolean };
}

export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "usage"; usage: TokenUsage }
  | { type: "done"; finishReason?: string }
  | { type: "error"; message: string };

export interface ModelPricing {
  /** USD per 1M tokens. */
  inputPer1M: number;
  outputPer1M: number;
  cacheReadPer1M?: number;
  reasoningPer1M?: number;
}

export interface ModelInfo {
  id: string;
  provider: string;
  displayName?: string;
  contextWindow?: number;
  pricing: ModelPricing;
}

export interface RunTarget {
  provider: string;
  model: string;
}

export interface ValidatorResult {
  pass: boolean;
  /** 0..1 partial credit where meaningful (json_schema: proportion of checks ok). */
  score: number;
  details: string[];
}

export type FormatMode = "native" | "prompted" | "none";

export interface CaseResult {
  caseId: string;
  suite: string;
  provider: string;
  model: string;
  repeat: number;
  ttftMs: number | null;
  totalMs: number;
  output: string;
  usage: TokenUsage;
  costUsd: number;
  pass: boolean;
  score: number;
  details: string[];
  formatMode: FormatMode;
  error?: string;
  startedAt: string;
}

export interface ModelSummary {
  provider: string;
  model: string;
  cases: number;
  passRate: number;
  avgScore: number;
  ttftP50Ms: number | null;
  ttftP95Ms: number | null;
  avgTotalMs: number;
  totalCostUsd: number;
  totalTokens: number;
}

export interface RunSummary {
  totalCases: number;
  passRate: number;
  totalCostUsd: number;
  byModel: ModelSummary[];
}

export interface StoredRun {
  id: string;
  createdAt: string;
  label: string;
  targets: RunTarget[];
  /** Benchmark suite versions snapshotted at run time, e.g. ["json-schema@1.0.0"]. */
  suites: string[];
  results: CaseResult[];
  summary: RunSummary;
}

/** Injected by web/cli: executes model-produced code against case tests. */
export type CodeTestRunner = (req: {
  language: "python" | "javascript";
  code: string;
  tests: string;
  timeoutMs?: number;
}) => Promise<{ pass: boolean; output: string }>;
