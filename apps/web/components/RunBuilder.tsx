"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { ProviderStatus } from "@/lib/server";
import { Badge, Card, envHintFor } from "@/components/ui";

export interface RunBuilderCase {
  id: string;
  difficulty?: string;
  description?: string;
  validatorType: string;
}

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

export default function RunBuilder({
  suiteId,
  cases,
  providers,
}: {
  suiteId: string;
  cases: RunBuilderCase[];
  providers: ProviderStatus[];
}) {
  const router = useRouter();
  const [selectedCases, setSelectedCases] = useState<Set<string>>(
    () => new Set(cases.map((c) => c.id)),
  );
  const [selectedTargets, setSelectedTargets] = useState<Set<string>>(() =>
    defaultTargets(providers),
  );
  const [repeats, setRepeats] = useState(1);
  const [label, setLabel] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const executions = useMemo(
    () => selectedCases.size * selectedTargets.size * repeats,
    [selectedCases, selectedTargets, repeats],
  );

  function toggleCase(id: string) {
    setSelectedCases((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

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
    if (selectedCases.size === 0) {
      setError("Select at least one case.");
      return;
    }
    if (selectedTargets.size === 0) {
      setError("Select at least one model.");
      return;
    }
    const targets = [...selectedTargets].map((key) => {
      const [provider, model] = key.split("::");
      return { provider, model };
    });
    setSubmitting(true);
    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          suiteId,
          caseIds: [...selectedCases],
          targets,
          repeats,
          label: label.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        runId?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.runId) {
        throw new Error(data?.error ?? `Request failed (HTTP ${res.status})`);
      }
      router.push(`/runs/${encodeURIComponent(data.runId)}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      {/* Cases */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium tracking-wide text-zinc-400 uppercase">
            Cases ({selectedCases.size}/{cases.length} selected)
          </h2>
          <div className="flex gap-2 text-xs">
            <button
              type="button"
              className="rounded border border-zinc-700 px-2 py-1 text-zinc-300 hover:border-emerald-500/60 hover:text-emerald-300"
              onClick={() => setSelectedCases(new Set(cases.map((c) => c.id)))}
            >
              Select all
            </button>
            <button
              type="button"
              className="rounded border border-zinc-700 px-2 py-1 text-zinc-300 hover:border-zinc-500"
              onClick={() => setSelectedCases(new Set())}
            >
              Clear
            </button>
          </div>
        </div>
        <Card className="divide-y divide-zinc-800">
          {cases.map((c) => (
            <label
              key={c.id}
              className="flex cursor-pointer items-start gap-3 px-4 py-3 text-sm hover:bg-zinc-900/80"
            >
              <input
                type="checkbox"
                checked={selectedCases.has(c.id)}
                onChange={() => toggleCase(c.id)}
                className="mt-0.5 h-4 w-4 accent-emerald-500"
              />
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-zinc-100">{c.id}</span>
                {c.description && (
                  <span className="block truncate text-xs text-zinc-400">{c.description}</span>
                )}
              </span>
              <span className="flex shrink-0 gap-1.5">
                {c.difficulty && <Badge>{c.difficulty}</Badge>}
                <Badge tone="zinc" className="font-mono">
                  {c.validatorType}
                </Badge>
              </span>
            </label>
          ))}
          {cases.length === 0 && (
            <p className="px-4 py-6 text-sm text-zinc-500">This suite has no cases.</p>
          )}
        </Card>
      </section>

      {/* Models + run options */}
      <aside className="space-y-6">
        <section>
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
                            enabled ? "cursor-pointer text-zinc-200" : "cursor-not-allowed text-zinc-600"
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
                    {p.models.length === 0 && (
                      <p className="text-xs text-zinc-600">no models</p>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-medium tracking-wide text-zinc-400 uppercase">Run</h2>
          <Card className="space-y-4 p-4">
            <label className="block text-xs text-zinc-400">
              Repeats
              <select
                value={repeats}
                onChange={(e) => setRepeats(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1.5 text-sm text-zinc-100"
              >
                {[1, 2, 3, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-zinc-400">
              Label (optional)
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={suiteId}
                className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-600"
              />
            </label>
            <p className="text-xs text-zinc-500">
              <span className="tabular-nums text-zinc-300">{executions}</span> executions ·{" "}
              {selectedCases.size} cases × {selectedTargets.size} models × {repeats} repeats
            </p>
            {error && (
              <p className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={submit}
              disabled={submitting || selectedCases.size === 0 || selectedTargets.size === 0}
              className="w-full rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting ? "Starting…" : "Run benchmark"}
            </button>
          </Card>
        </section>
      </aside>
    </div>
  );
}
