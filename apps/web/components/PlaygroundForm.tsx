"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { StoredRun } from "harness";
import type { ProviderStatus } from "@/lib/server";
import {
  Badge,
  Card,
  envHintFor,
  fmtInt,
  fmtMs,
  fmtUsd,
  passBadge,
} from "@/components/ui";

function targetKey(provider: string, model: string) {
  return `${provider}::${model}`;
}

function defaultTargets(providers: ProviderStatus[]): Set<string> {
  const selected = new Set<string>();
  for (const p of providers) {
    if (p.id === "mock") {
      for (const m of p.models) selected.add(targetKey(p.id, m));
    } else if (p.configured && p.models[0]) {
      selected.add(targetKey(p.id, p.models[0]));
    }
  }
  return selected;
}

export default function PlaygroundForm({ providers }: { providers: ProviderStatus[] }) {
  const [system, setSystem] = useState("");
  const [user, setUser] = useState("");
  const [temperature, setTemperature] = useState(0.7);
  const [selectedTargets, setSelectedTargets] = useState<Set<string>>(() =>
    defaultTargets(providers),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<StoredRun | null>(null);

  const selectedCount = selectedTargets.size;
  const results = useMemo(() => run?.results ?? [], [run]);

  function toggleTarget(provider: string, model: string) {
    const key = targetKey(provider, model);
    setSelectedTargets((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function submit() {
    setError(null);
    setRun(null);
    if (!user.trim()) {
      setError("Enter a user prompt first.");
      return;
    }
    if (selectedCount === 0) {
      setError("Select at least one model.");
      return;
    }
    const targets = [...selectedTargets].map((key) => {
      const [provider, model] = key.split("::");
      return { provider, model };
    });
    setSubmitting(true);
    try {
      const res = await fetch("/api/playground", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system: system.trim() || undefined,
          user,
          targets,
          temperature,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | StoredRun
        | { run?: StoredRun; error?: string }
        | null;
      if (!res.ok) {
        throw new Error(
          (data as { error?: string } | null)?.error ?? `Request failed (HTTP ${res.status})`,
        );
      }
      const stored = (data as { run?: StoredRun })?.run ?? (data as StoredRun);
      setRun(stored);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium tracking-wide text-zinc-400 uppercase">
              System prompt <span className="normal-case text-zinc-600">(optional)</span>
            </span>
            <textarea
              value={system}
              onChange={(e) => setSystem(e.target.value)}
              rows={3}
              placeholder="You are a concise, precise assistant…"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 font-mono text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium tracking-wide text-zinc-400 uppercase">
              User prompt
            </span>
            <textarea
              value={user}
              onChange={(e) => setUser(e.target.value)}
              rows={6}
              placeholder="Ask the models anything…"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 font-mono text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 flex items-center justify-between text-xs font-medium tracking-wide text-zinc-400 uppercase">
              Temperature
              <span className="font-mono text-zinc-200 normal-case tabular-nums">
                {temperature.toFixed(1)}
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.1}
              value={temperature}
              onChange={(e) => setTemperature(Number(e.target.value))}
              className="w-full accent-emerald-500"
            />
          </label>
          {error && (
            <p className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={submit}
            disabled={submitting || selectedCount === 0}
            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? "Running…" : `Run on ${selectedCount} model${selectedCount === 1 ? "" : "s"}`}
          </button>
        </div>

        <aside>
          <h2 className="mb-3 text-sm font-medium tracking-wide text-zinc-400 uppercase">Models</h2>
          <div className="space-y-3">
            {providers.map((p) => {
              const enabled = p.configured || p.id === "mock";
              const hint = envHintFor(p.id);
              return (
                <Card key={p.id} className="p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-mono text-sm font-semibold text-zinc-100">{p.id}</span>
                    {enabled ? (
                      <Badge tone="emerald">configured</Badge>
                    ) : (
                      <Badge>not configured</Badge>
                    )}
                  </div>
                  {!enabled && hint && (
                    <p className="mb-2 font-mono text-[11px] text-zinc-500">needs {hint}</p>
                  )}
                  <div className="space-y-1.5">
                    {p.models.map((m) => {
                      const key = targetKey(p.id, m);
                      return (
                        <label
                          key={m}
                          className={`flex items-center gap-2 text-sm ${
                            enabled
                              ? "cursor-pointer text-zinc-200"
                              : "cursor-not-allowed text-zinc-600"
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!enabled}
                            checked={enabled && selectedTargets.has(key)}
                            onChange={() => toggleTarget(p.id, m)}
                            className="h-4 w-4 accent-emerald-500 disabled:opacity-40"
                          />
                          <span className="truncate font-mono text-xs">{m}</span>
                        </label>
                      );
                    })}
                  </div>
                </Card>
              );
            })}
            {providers.length === 0 && (
              <p className="text-sm text-zinc-500">No providers registered.</p>
            )}
          </div>
        </aside>
      </div>

      {results.length > 0 && (
        <section className="mt-10">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-medium tracking-wide text-zinc-400 uppercase">Results</h2>
            {run && (
              <Link
                href={`/runs/${encodeURIComponent(run.id)}`}
                className="text-xs text-emerald-300 hover:underline"
              >
                Open saved run →
              </Link>
            )}
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            {results.map((r) => (
              <Card key={`${r.provider}::${r.model}::${r.repeat}`} className="p-4">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-zinc-200">
                    {r.provider}/{r.model}
                  </span>
                  {passBadge(r.pass, r.score)}
                  {r.error && <Badge tone="red">{r.error}</Badge>}
                </div>
                <pre className="mb-3 max-h-72 overflow-auto rounded-md bg-zinc-950 p-3 font-mono text-xs whitespace-pre-wrap text-zinc-200">
                  {r.output || "(empty output)"}
                </pre>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400 tabular-nums">
                  <span>TTFT {fmtMs(r.ttftMs)}</span>
                  <span>total {fmtMs(r.totalMs)}</span>
                  <span>
                    {fmtInt((r.usage?.inputTokens ?? 0) + (r.usage?.outputTokens ?? 0))} tokens
                  </span>
                  <span>{fmtUsd(r.costUsd)}</span>
                </div>
                {r.details?.length > 0 && (
                  <ul className="mt-2 list-inside list-disc font-mono text-[11px] text-zinc-500">
                    {r.details.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                )}
              </Card>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
