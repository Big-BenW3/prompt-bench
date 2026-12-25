import { NextResponse } from "next/server";
import { runToCsv, runToMarkdown } from "harness";
import type { StoredRun } from "harness";
import { getStoredRun, runFromChannel } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function fallbackCsv(run: StoredRun): string {
  const header = [
    "caseId", "suite", "provider", "model", "repeat", "pass", "score",
    "ttftMs", "totalMs", "inputTokens", "outputTokens", "costUsd", "error",
  ];
  const rows = (run.results ?? []).map((r) =>
    [
      r.caseId, r.suite, r.provider, r.model, r.repeat, r.pass, r.score,
      r.ttftMs, r.totalMs, r.usage?.inputTokens, r.usage?.outputTokens,
      r.costUsd, r.error ?? "",
    ].map(csvCell).join(","),
  );
  return [header.join(","), ...rows].join("\n") + "\n";
}

function fallbackMarkdown(run: StoredRun): string {
  const lines = [
    `# prompt-bench run ${run.id}`,
    "",
    `Created: ${run.createdAt} · Label: ${run.label}`,
    `Pass rate: ${((run.summary?.passRate ?? 0) * 100).toFixed(1)}% · Cost: $${(run.summary?.totalCostUsd ?? 0).toFixed(4)}`,
    "",
    "| Case | Provider/Model | Repeat | Pass | TTFT | Total | Cost |",
    "|---|---|---:|---|---:|---:|---:|",
  ];
  for (const r of run.results ?? []) {
    lines.push(
      `| ${r.caseId} | ${r.provider}/${r.model} | ${r.repeat} | ${r.pass ? "PASS" : "FAIL"} | ${r.ttftMs ?? "—"}ms | ${Math.round(r.totalMs)}ms | $${r.costUsd.toFixed(6)} |`,
    );
  }
  return lines.join("\n") + "\n";
}

export async function GET(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const format = new URL(req.url).searchParams.get("format") ?? "json";
    if (!["json", "csv", "md"].includes(format)) {
      return NextResponse.json(
        { error: "format must be one of: json, csv, md" },
        { status: 400 },
      );
    }
    const run = (await getStoredRun(params.id).catch(() => null)) ?? runFromChannel(params.id);
    if (!run) {
      return NextResponse.json({ error: `run not found: ${params.id}` }, { status: 404 });
    }

    let body: string;
    let contentType: string;
    if (format === "csv") {
      contentType = "text/csv; charset=utf-8";
      try {
        body = String((runToCsv as unknown as (r: StoredRun) => unknown)(run));
      } catch {
        body = fallbackCsv(run);
      }
    } else if (format === "md") {
      contentType = "text/markdown; charset=utf-8";
      try {
        body = String((runToMarkdown as unknown as (r: StoredRun) => unknown)(run));
      } catch {
        body = fallbackMarkdown(run);
      }
    } else {
      contentType = "application/json; charset=utf-8";
      body = JSON.stringify(run, null, 2);
    }

    return new Response(body, {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="prompt-bench-${params.id}.${format}"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
