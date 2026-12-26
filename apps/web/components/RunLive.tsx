"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CaseResult, StoredRun } from "harness";
import {
  Badge,
  Card,
  fmtMs,
  fmtPct,
  fmtUsd,
  passBadge,
  resultKey,
} from "@/components/ui";

type Status = "connecting" | "live" | "done" | "error";

function targetKey(provider: string, model: string) {
  return `${provider}::${model}`;
}

export default function RunLive({
  runId,
  initialRun,
}: {
  runId: string;
  initialRun: StoredRun | null;
}) {
  const [results, setResults] = useState<CaseResult[]>(initialRun?.results ?? []);
  const [finalRun, setFinalRun] = useState<StoredRun | null>(initialRun);
  const [status, setStatus] = useState<Status>(initialRun ? "done" : "connecting");
  const [error, setError] = useState<string | null>(null);
  const seen = useRef<Set<string>>(new Set((initialRun?.results ?? []).map(resultKey)));

  useEffect(() => {
    const source = new EventSource(`/api/runs/${encodeURIComponent(runId)}/stream`);
    setStatus((s) => (s === "done" && initialRun ? s : "live"));

    source.onmessage = (event) => {
      let data: {
        type?: string;
        result?: CaseResult;
        run?: StoredRun;
        message?: string;
      };
      try {
        data = JSON.parse(event.data) as typeof data;
      } catch {
        return;
      }
      if (data.type === "result" && data.result) {
        const key = resultKey(data.result);
        if (!seen.current.has(key)) {
          seen.current.add(key);
          const result = data.result;
          setResults((prev) => [...prev, result]);
        }
        setStatus("live");
      } else if (data.type === "done") {
        if (data.run) {
          setFinalRun(data.run);
          setResults(data.run.results ?? []);
          seen.current = new Set((data.run.results ?? []).map(resultKey));
        }
        setStatus("done");
        source.close();
      } else if (data.type === "error") {
        setError(data.message ?? "run failed");
        setStatus("error");
        source.close();
      }
    };

    source.onerror = () => {
      // EventSource also fires this when the server closes a finished
      // stream; only surface it if we have no run data at all.
      if (source.readyState === EventSource.CLOSED && seen.current.size === 0) {
        setStatus((s) => (s === "done" ? s : "error"));
        setError((e) => e ?? "connection to run stream closed unexpectedly");
      }
    };

    return () => {
      source.close();
    };
    // initialRun intentionally read once for seeding/dedupe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  const targets = useMemo(() => {
    const fromRun = finalRun?.targets ?? [];
    const keys = new Map<string, { provider: string; model: string }>();
    for (const t of fromRun) keys.set(targetKey(t.provider, t.model), t);
    for (const r of results) {
      keys.set(targetKey(r.provider, r.model), { provider: r.provider, model: r.model });
    }
    return [...keys.values()];
  }, [finalRun, results]);

  const caseIds = useMemo(() => {
    const seenCases = new Set<string>();
    const ordered: string[] = [];
    for (const r of results) {
      if (!seenCases.has(r.caseId)) {
        seenCases.add(r.caseId);
        ordered.push(r.caseId);
      }
    }
    return ordered;
  }, [results]);

  const liveSummary = useMemo(() => {
    const passRate = results.length
      ? results.filter((r) => r.pass).length / results.length
      : 0;
    const totalCost = results.reduce((sum, r) => sum + (r.costUsd ?? 0), 0);
    const ttfts = results
      .map((r) => r.ttftMs)
      .filter((v): v is number => typeof v === "number");
    const avgTtft = ttfts.length ? ttfts.reduce((a, b) => a + b, 0) / ttfts.length : null;
    return { passRate, totalCost, avgTtft };
  }, [results]);

  const summary = finalRun?.summary;
  const passRate = status === "done" && summary ? summary.passRate : liveSummary.passRate;
  const totalCost =
    status === "done" && summary ? summary.totalCostUsd : liveSummary.totalCost;
  const avgTtft = summary?.byModel?.length
    ? (() => {
        const vals = summary.byModel
          .map((m) => m.ttftP50Ms)
          .filter((v): v is number => typeof v === "number");
        return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      })()
    : liveSummary.avgTtft;

  const failures = results.filter((r) => !r.pass || r.error);

  const failureGroups = useMemo(() => {
    const groups = new Map<string, { provider: string; model: string; signature: string; items: CaseResult[] }>();
    for (const r of failures) {
      const signature = r.error ?? r.details?.[0] ?? "validator failed";
      const key = r.provider + "::" + r.model + "::" + signature;
      let g = groups.get(key);
      if (!g) { g = { provider: r.provider, model: r.model, signature, items: [] }; groups.set(key, g); }
      g.items.push(r);
    }
    return [...groups.values()].sort((a, b) => b.items.length - a.items.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results]);

  const exportHref = (format: string) =>
    `/api/runs/${encodeURIComponent(runId)}/export?format=${format}`;

  return (
    <div>
      {/* Summary cards */}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs tracking-wide text-zinc-9000 uppercase">Pass rate</p>
          <p className="mt-1 text-2xl font-semibold text-zinc-900 tabular-nums">
            {fmtPct(passRate)}
          </p>
          <p className="mt-1 text-xs text-zinc-9000 tabular-nums">
            {results.filter((r) => r.pass).length}/{results.length} passing
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs tracking-wide text-zinc-9000 uppercase">Total cost</p>
          <p className="mt-1 text-2xl font-semibold text-zinc-900 tabular-nums">
            {fmtUsd(totalCost)}
          </p>
          <p className="mt-1 text-xs text-zinc-9000">across all models &amp; repeats</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs tracking-wide text-zinc-9000 uppercase">Avg TTFT</p>
          <p className="mt-1 text-2xl font-semibold text-zinc-900 tabular-nums">
            {fmtMs(avgTtft)}
          </p>
          <p className="mt-1 text-xs text-zinc-9000">time to first token</p>
        </Card>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {status === "live" || status === "connecting" ? (
          <Badge tone="amber">● running…</Badge>
        ) : status === "done" ? (
          <Badge tone="emerald">✓ finished</Badge>
        ) : (
          <Badge tone="red">✗ failed</Badge>
        )}
        <span className="text-xs text-zinc-9000 tabular-nums">
          {results.length} result{results.length === 1 ? "" : "s"} streamed
        </span>
        <span className="ml-auto flex gap-2">
          {(
            [
              ["json", "JSON"],
              ["csv", "CSV"],
              ["md", "Markdown"],
            ] as const
          ).map(([format, label]) => (
            <a
              key={format}
              href={exportHref(format)}
              className="rounded-lg border border-zinc-200 bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-800 transition hover:border-violet-400 hover:text-violet-600"
            >
              ⤓ {label}
            </a>
          ))}
        </span>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {/* Matrix */}
      {results.length === 0 && status !== "error" ? (
        <Card className="p-6 text-sm text-zinc-9000">
          Waiting for the first result… models are being called now.
        </Card>
      ) : results.length > 0 ? (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-xs text-zinc-500">
                <th className="px-4 py-2.5 font-medium">Case</th>
                {targets.map((t) => (
                  <th key={targetKey(t.provider, t.model)} className="px-4 py-2.5 font-medium">
                    <span className="font-mono text-zinc-800">{t.provider}</span>
                    <span className="block max-w-[220px] truncate font-mono text-[11px] text-zinc-9000">
                      {t.model}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {caseIds.map((caseId) => (
                <tr key={caseId} className="align-top">
                  <td className="px-4 py-2.5 font-mono text-xs text-zinc-800">{caseId}</td>
                  {targets.map((t) => {
                    const cell = results.filter(
                      (r) =>
                        r.caseId === caseId && r.provider === t.provider && r.model === t.model,
                    );
                    if (cell.length === 0) {
                      return (
                        <td key={targetKey(t.provider, t.model)} className="px-4 py-2.5 text-zinc-600">
                          …
                        </td>
                      );
                    }
                    return (
                      <td key={targetKey(t.provider, t.model)} className="px-4 py-2.5">
                        <div className="space-y-1.5">
                          {cell.map((r) => (
                            <div key={resultKey(r)} className="flex items-center gap-2 text-xs">
                              <span className={r.pass ? "text-emerald-600" : "text-red-500"}>
                                {r.pass ? "✓" : "✗"}
                              </span>
                              {r.repeat > 1 && (
                                <span className="text-zinc-9000 tabular-nums">#{r.repeat}</span>
                              )}
                              <span className="text-zinc-500 tabular-nums">{fmtMs(r.ttftMs)}</span>
                              <span className="text-zinc-9000 tabular-nums">{fmtUsd(r.costUsd)}</span>
                              {r.error && <span className="text-red-600">error</span>}
                            </div>
                          ))}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : null}

      {/* Failures - grouped by model + cause so identical errors collapse into one row */}
      {failureGroups.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-medium tracking-wide text-zinc-500 uppercase">
            Failures ({failures.length} in {failureGroups.length} group{failureGroups.length === 1 ? "" : "s"})
          </h2>
          <div className="space-y-3">
            {failureGroups.map((g) => (
              <Card key={g.provider + "::" + g.model + "::" + g.signature} className="overflow-hidden">
                <details open={failureGroups.length <= 2 && g.items.length <= 6}>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-sm hover:bg-zinc-50/70">
                    <span className="font-mono text-zinc-900">{g.provider}/{g.model}</span>
                    <Badge tone="red">{g.items.length} failing</Badge>
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-zinc-500">{g.signature}</span>
                  </summary>
                  <div className="divide-y divide-zinc-100 border-t border-zinc-200">
                    {g.items.map((r) => (
                      <div key={resultKey(r)} className="space-y-2 px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-zinc-900">{r.caseId}{r.repeat > 1 ? " #" + r.repeat : ""}</span>
                          {passBadge(r.pass, r.score)}
                        </div>
                        {!r.error && r.details?.length > 0 && (
                          <ul className="list-inside list-disc font-mono text-xs text-zinc-700">
                            {r.details.map((d, i) => (<li key={i}>{d}</li>))}
                          </ul>
                        )}
                        {r.output && (
                          <details>
                            <summary className="cursor-pointer text-xs text-zinc-9000 hover:text-zinc-700">Output</summary>
                            <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-zinc-950 p-3 font-mono text-xs whitespace-pre-wrap text-zinc-200">{r.output}</pre>
                          </details>
                        )}
                      </div>
                    ))}
                  </div>
                </details>
              </Card>
            ))}
          </div>
        </section>
      )}
      {/* Per-model summary when finished */}
      {status === "done" && summary?.byModel?.length ? (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-medium tracking-wide text-zinc-500 uppercase">
            By model
          </h2>
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-xs text-zinc-500">
                  <th className="px-4 py-2.5 font-medium">Model</th>
                  <th className="px-4 py-2.5 font-medium">Pass rate</th>
                  <th className="px-4 py-2.5 font-medium">Avg score</th>
                  <th className="px-4 py-2.5 font-medium">TTFT p50</th>
                  <th className="px-4 py-2.5 font-medium">Tokens</th>
                  <th className="px-4 py-2.5 font-medium">Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {summary.byModel.map((m) => (
                  <tr key={targetKey(m.provider, m.model)}>
                    <td className="px-4 py-2.5 font-mono text-xs text-zinc-800">
                      {m.provider}/{m.model}
                    </td>
                    <td className="px-4 py-2.5"><span className="flex items-center gap-2"><span className="tabular-nums">{fmtPct(m.passRate)}</span><span className="h-1.5 w-16 overflow-hidden rounded-full bg-zinc-100" role="img" aria-label={"pass rate " + fmtPct(m.passRate)}><span className={"block h-full origin-left " + (m.passRate >= 0.5 ? "bg-emerald-500" : "bg-red-500")} style={{ transform: "scaleX(" + Math.min(1, Math.max(0, m.passRate)) + ")" }} /></span></span></td>
                    <td className="px-4 py-2.5 tabular-nums">{m.avgScore.toFixed(2)}</td>
                    <td className="px-4 py-2.5 tabular-nums">{fmtMs(m.ttftP50Ms)}</td>
                    <td className="px-4 py-2.5 tabular-nums">{m.totalTokens.toLocaleString()}</td>
                    <td className="px-4 py-2.5 tabular-nums">{fmtUsd(m.totalCostUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </section>
      ) : null}
    </div>
  );
}
