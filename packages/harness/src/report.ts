/**
 * Run reporting: render a stored run as Markdown or CSV text.
 */
import type { StoredRun } from "./types.js";

/** Escape a value for use inside a Markdown table cell. */
function mdCell(value: string | number): string {
  return String(value).replace(/\|/g, "\\|").replace(/\n/g, " ");
}

/** RFC 4180 CSV field quoting. */
function csvField(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Render a run as a Markdown report with per-model table and failures. */
export function runToMarkdown(run: StoredRun): string {
  const { summary } = run;
  const lines: string[] = [
    `# Benchmark run ${run.id}`,
    "",
    `- Label: ${run.label || "—"}`,
    `- Date: ${run.createdAt}`,
    `- Suites: ${run.suites.length > 0 ? run.suites.join(", ") : "—"}`,
    `- Targets: ${
      run.targets.length > 0
        ? run.targets.map((t) => `${t.provider}/${t.model}`).join(", ")
        : "—"
    }`,
    `- Pass rate: ${(summary.passRate * 100).toFixed(1)}% (${summary.totalCases} cases)`,
    `- Total cost: $${summary.totalCostUsd.toFixed(4)}`,
    "",
    "## By model",
    "",
    "| Provider | Model | Cases | Pass rate | Avg score | TTFT p50 (ms) | TTFT p95 (ms) | Avg total (ms) | Cost (USD) | Tokens |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|",
  ];

  for (const m of summary.byModel) {
    lines.push(
      `| ${mdCell(m.provider)} | ${mdCell(m.model)} | ${m.cases} | ${(
        m.passRate * 100
      ).toFixed(1)}% | ${m.avgScore.toFixed(3)} | ${
        m.ttftP50Ms === null ? "n/a" : m.ttftP50Ms.toFixed(1)
      } | ${m.ttftP95Ms === null ? "n/a" : m.ttftP95Ms.toFixed(1)} | ${m.avgTotalMs.toFixed(1)} | ${m.totalCostUsd.toFixed(4)} | ${m.totalTokens} |`,
    );
  }

  const failures = run.results.filter((r) => !r.pass);
  lines.push("", "## Failures", "");
  if (failures.length === 0) {
    lines.push("_All cases passed._");
  } else {
    for (const r of failures) {
      const detail = r.error ?? r.details[0] ?? "failed";
      lines.push(
        `- \`${r.caseId}\` ${r.provider}/${r.model} (repeat ${r.repeat}): ${detail}`,
      );
    }
  }

  return `${lines.join("\n")}\n`;
}

/** Render a run as CSV with one row per case result. */
export function runToCsv(run: StoredRun): string {
  const headers = [
    "caseId",
    "suite",
    "provider",
    "model",
    "repeat",
    "pass",
    "score",
    "ttftMs",
    "totalMs",
    "inputTokens",
    "outputTokens",
    "costUsd",
    "error",
  ];
  const lines = [headers.join(",")];
  for (const r of run.results) {
    lines.push(
      [
        csvField(r.caseId),
        csvField(r.suite),
        csvField(r.provider),
        csvField(r.model),
        csvField(r.repeat),
        csvField(r.pass),
        csvField(r.score),
        csvField(r.ttftMs),
        csvField(r.totalMs),
        csvField(r.usage.inputTokens),
        csvField(r.usage.outputTokens),
        csvField(r.costUsd),
        csvField(r.error),
      ].join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}
