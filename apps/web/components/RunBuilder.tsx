"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { ProviderStatus } from "@/lib/server";
import { Badge, Card } from "@/components/ui";
import ModelPicker, { defaultTargets, targetKey } from "@/components/ModelPicker";

export interface RunBuilderCase {
  id: string;
  difficulty?: string;
  description?: string;
  validatorType: string;
  repeats?: number;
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

  const executions = useMemo(() => {
    // Runner honors per-case repeats (c.repeats) over the global setting.
    const perCase = cases
      .filter((c) => selectedCases.has(c.id))
      .reduce((sum, c) => sum + (c.repeats ?? repeats), 0);
    return perCase * selectedTargets.size;
  }, [cases, selectedCases, selectedTargets, repeats]);

  const hasRepeatOverrides = cases.some(
    (c) => selectedCases.has(c.id) && c.repeats !== undefined && c.repeats !== repeats,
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
          <h2 className="text-sm font-medium tracking-wide text-zinc-500 uppercase">
            Cases ({selectedCases.size}/{cases.length} selected)
          </h2>
          <div className="flex gap-2 text-xs">
            <button
              type="button"
              className="rounded border border-zinc-200 px-2 py-1 text-zinc-700 hover:border-violet-400 hover:text-violet-600"
              onClick={() => setSelectedCases(new Set(cases.map((c) => c.id)))}
            >
              Select all
            </button>
            <button
              type="button"
              className="rounded border border-zinc-200 px-2 py-1 text-zinc-700 hover:border-zinc-500"
              onClick={() => setSelectedCases(new Set())}
            >
              Clear
            </button>
          </div>
        </div>
        <Card className="divide-y divide-zinc-100">
          {cases.map((c) => (
            <label
              key={c.id}
              className="flex cursor-pointer items-start gap-3 px-4 py-3 text-sm hover:bg-zinc-50"
            >
              <input
                type="checkbox"
                checked={selectedCases.has(c.id)}
                onChange={() => toggleCase(c.id)}
                className="mt-0.5 h-4 w-4 accent-violet-600"
              />
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-zinc-900">{c.id}</span>
                {c.description && (
                  <span className="block truncate text-xs text-zinc-500">{c.description}</span>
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
            <p className="px-4 py-6 text-sm text-zinc-9000">This suite has no cases.</p>
          )}
        </Card>
      </section>

      {/* Models + run options */}
      <aside className="space-y-6">
        <section>
          <h2 className="mb-3 text-sm font-medium tracking-wide text-zinc-500 uppercase">Models</h2>
          <ModelPicker providers={providers} selected={selectedTargets} onToggle={toggleTarget} />        </section>

        <section>
          <h2 className="mb-3 text-sm font-medium tracking-wide text-zinc-500 uppercase">Run</h2>
          <Card className="space-y-4 p-4">
            <label className="block text-xs text-zinc-500">
              Repeats
              <select
                value={repeats}
                onChange={(e) => setRepeats(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-zinc-200 bg-zinc-100 px-2 py-1.5 text-sm text-zinc-900"
              >
                {[1, 2, 3, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-zinc-500">
              Label (optional)
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={suiteId}
                className="mt-1 w-full rounded-lg border border-zinc-200 bg-zinc-100 px-2 py-1.5 text-sm text-zinc-900 placeholder:text-zinc-400"
              />
            </label>
            <p className="text-xs text-zinc-9000">
              <span className="tabular-nums text-zinc-700">{executions}</span> executions ·{" "}
              {selectedCases.size} cases × {selectedTargets.size} models
              {hasRepeatOverrides ? " · per-case repeats where set" : " × " + repeats + " repeats"}
            </p>
            {error && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={submit}
              disabled={submitting || selectedCases.size === 0 || selectedTargets.size === 0}
              className="press w-full rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting ? "Starting…" : "Run benchmark"}
            </button>
          </Card>
        </section>
      </aside>
    </div>
  );
}
