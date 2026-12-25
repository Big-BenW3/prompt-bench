/**
 * Server-only helpers: store singleton, suite loading, provider status,
 * local summary fallback, and the in-memory run registry used to stream
 * results to the browser over SSE while a run executes in-process.
 *
 * The harness/sandbox packages are built in parallel, so calls whose exact
 * shape is documented but not yet final are normalised here in one place
 * (runCases result, summarize result, store method names).
 */
import {
  findBenchmarksDir,
  getProvider,
  loadBenchmarks,
  makeRunId,
  openStore,
  providers,
  runCases,
  summarize,
} from "harness";
import type {
  BenchmarkCase,
  CaseResult,
  RunSummary,
  RunTarget,
  StoredRun,
  Suite,
} from "harness";
import { runCodeTest } from "sandbox";

/* ------------------------------------------------------------------ store */

type AnyStore = Record<string, (...args: never[]) => unknown>;

let storeSingleton: Promise<AnyStore> | null = null;

export function getStore(): Promise<AnyStore> {
  if (!storeSingleton) {
    storeSingleton = (async (): Promise<AnyStore> => {
      const opened = await (openStore as unknown as (path?: string) => unknown)(
        process.env.PROMPT_BENCH_DB,
      );
      return (opened ?? {}) as AnyStore;
    })();
  }
  return storeSingleton;
}

const SAVE_METHODS = [
  "saveRun",
  "save",
  "insertRun",
  "putRun",
  "addRun",
  "createRun",
  "storeRun",
  "persistRun",
] as const;
const GET_METHODS = ["getRun", "getRunById", "fetchRun", "loadRun"] as const;
const LIST_METHODS = ["listRuns", "list", "getRuns", "allRuns", "findRuns"] as const;

export async function saveRunToStore(run: StoredRun): Promise<void> {
  const store = await getStore();
  if (store instanceof Map) {
    store.set(run.id, run);
    return;
  }
  for (const method of SAVE_METHODS) {
    const fn = store[method];
    if (typeof fn === "function") {
      await (fn as (this: unknown, arg: unknown) => unknown).call(store, run);
      return;
    }
  }
  throw new Error("harness store exposes no save method (tried: saveRun, save, insertRun, ...)");
}

export async function getStoredRun(id: string): Promise<StoredRun | null> {
  const store = await getStore();
  if (store instanceof Map) {
    return (store.get(id) as StoredRun | undefined) ?? null;
  }
  for (const method of GET_METHODS) {
    const fn = store[method];
    if (typeof fn === "function") {
      const run = (await (fn as (this: unknown, arg: unknown) => unknown).call(store, id)) as
        | StoredRun
        | undefined
        | null;
      return run ?? null;
    }
  }
  return null;
}

/**
 * Lightweight run-list row. The harness store's listRuns returns metadata
 * (RunMeta), not full StoredRuns; normalise both shapes here so pages can
 * rely on flat passRate/totalCostUsd/targetCount/totalCases fields.
 */
export interface RunListItem {
  id: string;
  createdAt: string;
  label: string;
  suites: string[];
  targetCount: number;
  totalCases: number;
  passRate: number;
  totalCostUsd: number;
}

function normalizeRunListItem(raw: unknown): RunListItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const summary = (r.summary ?? {}) as Record<string, unknown>;
  const num = (...vals: unknown[]): number => {
    for (const v of vals) if (typeof v === "number" && Number.isFinite(v)) return v;
    return 0;
  };
  return {
    id: String(r.id ?? ""),
    createdAt: String(r.createdAt ?? ""),
    label: String(r.label ?? r.id ?? "Run"),
    suites: Array.isArray(r.suites) ? r.suites.map(String) : [],
    targetCount: num(r.targetCount, Array.isArray(r.targets) ? r.targets.length : undefined),
    totalCases: num(
      r.totalCases,
      summary.totalCases,
      Array.isArray(r.results) ? r.results.length : undefined,
    ),
    passRate: num(r.passRate, summary.passRate),
    totalCostUsd: num(r.totalCostUsd, summary.totalCostUsd),
  };
}

function normalizeRunList(raw: unknown): RunListItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(normalizeRunListItem)
    .filter((item): item is RunListItem => item !== null && item.id.length > 0);
}

export async function listRuns(limit = 50): Promise<RunListItem[]> {
  const store = await getStore();
  if (store instanceof Map) {
    return normalizeRunList([...store.values()]).slice(0, limit);
  }
  let fn: ((...args: never[]) => unknown) | undefined;
  for (const method of LIST_METHODS) {
    if (typeof store[method] === "function") {
      fn = store[method];
      break;
    }
  }
  if (typeof fn !== "function") return [];
  const raw = (await (fn as (this: unknown, arg: unknown) => unknown).call(store, limit)) as unknown;
  if (Array.isArray(raw)) return normalizeRunList(raw);
  const maybe = raw as { runs?: unknown; items?: unknown } | null;
  if (maybe && Array.isArray(maybe.runs)) return normalizeRunList(maybe.runs);
  if (maybe && Array.isArray(maybe.items)) return normalizeRunList(maybe.items);
  return [];
}

/* ----------------------------------------------------------------- suites */

export async function getBenchmarksDir(): Promise<string | null> {
  if (process.env.BENCHMARKS_DIR) return process.env.BENCHMARKS_DIR;
  try {
    const dir = await (findBenchmarksDir as unknown as () => unknown)();
    return typeof dir === "string" && dir.length > 0 ? dir : null;
  } catch {
    return null;
  }
}

let suitesCache: Promise<Suite[]> | null = null;

export function getSuites(): Promise<Suite[]> {
  if (!suitesCache) {
    suitesCache = (async (): Promise<Suite[]> => {
      try {
        const dir = await getBenchmarksDir();
        if (!dir) return [];
        const loaded = await (loadBenchmarks as unknown as (d: string) => unknown)(dir);
        if (Array.isArray(loaded)) return loaded as Suite[];
        const maybe = loaded as { suites?: unknown } | null;
        if (maybe && Array.isArray(maybe.suites)) return maybe.suites as Suite[];
        return [];
      } catch (err) {
        console.error("[prompt-bench] failed to load benchmark suites:", err);
        return [];
      }
    })();
  }
  return suitesCache;
}

export function invalidateSuitesCache(): void {
  suitesCache = null;
}

/** e.g. ["json-schema@1.0.0"] — distinct case suite@version pairs, sorted. */
export function suiteLabelsFor(cases: BenchmarkCase[]): string[] {
  const labels = new Set<string>();
  for (const c of cases) labels.add(`${c.suite}@${c.version}`);
  return [...labels].sort();
}

/* -------------------------------------------------------------- providers */

export interface ProviderStatus {
  id: string;
  configured: boolean;
  models: string[];
}

function providerListRaw(): Array<Record<string, unknown>> {
  const raw = providers as unknown;
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === "function") {
    try {
      const called = (raw as () => unknown)();
      if (Array.isArray(called)) list = called;
    } catch {
      list = [];
    }
  } else if (raw instanceof Map) list = [...raw.values()];
  else if (raw && typeof raw === "object") list = Object.values(raw as Record<string, unknown>);
  return list.filter(
    (item): item is Record<string, unknown> =>
      typeof item === "object" && item !== null,
  );
}

export function getProviderStatus(): ProviderStatus[] {
  return providerListRaw().map((p) => {
    const configuredRaw = p.isConfigured ?? p.configured;
    const configured =
      typeof configuredRaw === "function"
        ? Boolean((configuredRaw as () => unknown).call(p))
        : Boolean(configuredRaw);
    const modelsRaw = Array.isArray(p.models)
      ? (p.models as unknown[])
      : Array.isArray(p.modelIds)
        ? (p.modelIds as unknown[])
        : [];
    const models = modelsRaw.map((m) =>
      typeof m === "string" ? m : String((m as { id?: unknown })?.id ?? m),
    );
    return { id: String(p.id), configured, models };
  });
}

export function getProviderById(id: string): Record<string, unknown> | undefined {
  try {
    const p = (getProvider as unknown as (providerId: string) => unknown)(id) as Record<
      string,
      unknown
    > | null;
    if (p) return p;
  } catch {
    /* fall through to registry lookup */
  }
  return providerListRaw().find((p) => String(p.id) === id);
}

/* ---------------------------------------------------------- local summary */

export function computeSummaryLocal(results: CaseResult[], targets: RunTarget[]): RunSummary {
  const byKey = new Map<string, CaseResult[]>();
  for (const r of results) {
    const key = `${r.provider}\u0000${r.model}`;
    const bucket = byKey.get(key) ?? [];
    bucket.push(r);
    byKey.set(key, bucket);
  }
  const keyFor = targets.length
    ? targets.map((t) => `${t.provider}\u0000${t.model}`)
    : [...byKey.keys()];
  const byModel = keyFor.map((key) => {
    const bucket = byKey.get(key) ?? [];
    const ttfts = bucket
      .map((r) => r.ttftMs)
      .filter((v): v is number => typeof v === "number")
      .sort((a, b) => a - b);
    const pct = (q: number) =>
      ttfts.length ? ttfts[Math.min(ttfts.length - 1, Math.floor(q * ttfts.length))] : null;
    const [provider, model] = key.split("\u0000");
    return {
      provider,
      model,
      cases: bucket.length,
      passRate: bucket.length ? bucket.filter((r) => r.pass).length / bucket.length : 0,
      avgScore: bucket.length
        ? bucket.reduce((sum, r) => sum + (r.score ?? 0), 0) / bucket.length
        : 0,
      ttftP50Ms: pct(0.5),
      ttftP95Ms: pct(0.95),
      avgTotalMs: bucket.length
        ? bucket.reduce((sum, r) => sum + (r.totalMs ?? 0), 0) / bucket.length
        : 0,
      totalCostUsd: bucket.reduce((sum, r) => sum + (r.costUsd ?? 0), 0),
      totalTokens: bucket.reduce(
        (sum, r) => sum + (r.usage?.inputTokens ?? 0) + (r.usage?.outputTokens ?? 0),
        0,
      ),
    };
  });
  return {
    totalCases: results.length,
    passRate: results.length ? results.filter((r) => r.pass).length / results.length : 0,
    totalCostUsd: results.reduce((sum, r) => sum + (r.costUsd ?? 0), 0),
    byModel,
  };
}

async function summariseResults(
  results: CaseResult[],
  targets: RunTarget[],
): Promise<RunSummary> {
  try {
    const raw = (await (summarize as unknown as (...args: unknown[]) => unknown)(
      results,
      targets,
    )) as Partial<RunSummary> | null;
    if (raw && Array.isArray(raw.byModel) && typeof raw.passRate === "number") {
      return raw as RunSummary;
    }
  } catch {
    /* fall back to the local implementation */
  }
  return computeSummaryLocal(results, targets);
}

export async function makeRunIdSafe(): Promise<string> {
  return String(await (makeRunId as unknown as () => unknown)());
}

/* ------------------------------------------------------------ run channel */

export type RunEvent =
  | { type: "result"; result: CaseResult }
  | { type: "done"; run: StoredRun }
  | { type: "error"; message: string };

export interface RunChannel {
  listeners: Set<(event: RunEvent) => void>;
  done: boolean;
  results: CaseResult[];
  run?: StoredRun;
  error?: string;
}

const channels = new Map<string, RunChannel>();

export function createRunChannel(runId: string): RunChannel {
  const channel: RunChannel = { listeners: new Set(), done: false, results: [] };
  channels.set(runId, channel);
  return channel;
}

export function getRunChannel(runId: string): RunChannel | undefined {
  return channels.get(runId);
}

function broadcast(channel: RunChannel, event: RunEvent): void {
  for (const listener of [...channel.listeners]) {
    try {
      listener(event);
    } catch {
      channel.listeners.delete(listener);
    }
  }
}

export function subscribeRun(
  runId: string,
  listener: (event: RunEvent) => void,
): () => void {
  const channel = channels.get(runId) ?? createRunChannel(runId);
  channel.listeners.add(listener);
  return () => {
    channel.listeners.delete(listener);
  };
}

/** Synthetic StoredRun for a still-running / finished-in-memory channel. */
export function runFromChannel(runId: string, label = "Run"): StoredRun | null {
  const channel = channels.get(runId);
  if (!channel) return null;
  if (channel.run) return channel.run;
  const targets: RunTarget[] = [];
  const seen = new Set<string>();
  for (const r of channel.results) {
    const key = `${r.provider}\u0000${r.model}`;
    if (!seen.has(key)) {
      seen.add(key);
      targets.push({ provider: r.provider, model: r.model });
    }
  }
  return {
    id: runId,
    createdAt: new Date().toISOString(),
    label,
    targets,
    suites: [...new Set(channel.results.map((r) => r.suite))],
    results: channel.results,
    summary: computeSummaryLocal(channel.results, targets),
  };
}

export interface ExecuteRunParams {
  runId: string;
  cases: BenchmarkCase[];
  targets: RunTarget[];
  repeats?: number;
  temperature?: number;
  label: string;
  suites: string[];
}

async function executeRun(params: ExecuteRunParams): Promise<StoredRun> {
  const { runId, cases, targets, repeats, temperature, label, suites } = params;
  const channel = channels.get(runId) ?? createRunChannel(runId);

  const onResult = (result: CaseResult) => {
    channel.results.push(result);
    broadcast(channel, { type: "result", result });
  };

  const raw = await (runCases as unknown as (opts: unknown) => unknown)({
    cases,
    targets,
    repeats,
    temperature,
    codeTest: runCodeTest,
    onResult,
  });

  let results: CaseResult[];
  if (Array.isArray(raw)) {
    results = raw as CaseResult[];
  } else if (raw && Array.isArray((raw as { results?: unknown }).results)) {
    results = (raw as { results: CaseResult[] }).results;
  } else if (raw && (raw as { run?: { results?: unknown } }).run?.results) {
    results = (raw as { run: { results: CaseResult[] } }).run.results;
  } else {
    results = channel.results;
  }
  // If the runner returned results without (or in addition to) onResult
  // callbacks, broadcast whatever has not been streamed yet.
  if (results.length < channel.results.length && channel.results.length > 0) {
    results = channel.results;
  } else {
    for (const result of results.slice(channel.results.length)) {
      channel.results.push(result);
      broadcast(channel, { type: "result", result });
    }
  }

  const run: StoredRun = {
    id: runId,
    createdAt: new Date().toISOString(),
    label,
    targets,
    suites,
    results,
    summary: await summariseResults(results, targets),
  };

  try {
    await saveRunToStore(run);
  } catch (err) {
    // Keep the run usable in-session (stream/export via channel) even if
    // persistence fails; log loudly so the integrator notices.
    console.error(`[prompt-bench] failed to save run ${runId}:`, err);
  }

  channel.run = run;
  channel.done = true;
  broadcast(channel, { type: "done", run });
  return run;
}

/** Fire-and-forget background run; results stream via the run channel. */
export function startRunInBackground(params: ExecuteRunParams): void {
  const channel = channels.get(params.runId) ?? createRunChannel(params.runId);
  void executeRun(params).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[prompt-bench] run ${params.runId} failed:`, err);
    channel.done = true;
    channel.error = message;
    broadcast(channel, { type: "error", message });
  });
}

/**
 * Awaited run (playground). Shares the channel machinery so the finished
 * run also appears on /runs/[id] and in the store.
 */
export async function executeRunAwaited(params: ExecuteRunParams): Promise<StoredRun> {
  const channel = channels.get(params.runId) ?? createRunChannel(params.runId);
  try {
    return await executeRun(params);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    channel.done = true;
    channel.error = message;
    broadcast(channel, { type: "error", message });
    throw err;
  }
}
