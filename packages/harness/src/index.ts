/**
 * prompt-bench harness — public API barrel.
 * Import from "harness" in web/cli; deep imports stay available via files.
 */
export * from "./types.js";

export { validateOutput, extractCodeBlock } from "./validators.js";

export {
  runCases,
  summarize,
  computeCost,
  renderPrompt,
  estimateUsage,
  makeRunId,
} from "./runner.js";
export type { RunOptions } from "./runner.js";

export { openStore } from "./store.js";
export type { Store, RunMeta } from "./store.js";

export { loadBenchmarks, findBenchmarksDir, caseZodSchema } from "./loadBenchmarks.js";

export { runToMarkdown, runToCsv } from "./report.js";

export {
  providers,
  getProvider,
  configuredProviders,
  allModels,
} from "./providers/registry.js";
export type { ProviderAdapter } from "./providers/registry.js";

export { MODEL_CATALOG, modelsForProvider } from "./providers/catalog.js";
