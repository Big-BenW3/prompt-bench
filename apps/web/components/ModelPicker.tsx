"use client";

import { useState } from "react";
import type { ProviderStatus } from "@/lib/server";
import { Badge, Card, envHintFor } from "@/components/ui";

export function targetKey(provider: string, model: string) {
  return provider + "::" + model;
}

/** Default selection: every mock model (always available, zero keys) plus the
 *  first model of each configured provider. */
export function defaultTargets(providers: ProviderStatus[]): Set<string> {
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

function isEnabled(p: ProviderStatus) {
  return p.configured || p.id === "mock";
}

function ProviderCard({
  provider,
  selected,
  onToggle,
}: {
  provider: ProviderStatus;
  selected: Set<string>;
  onToggle: (provider: string, model: string) => void;
}) {
  return (
    <Card className="p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-mono text-sm font-semibold text-zinc-900">{provider.id}</span>
        <Badge tone="emerald">configured</Badge>
      </div>
      <div className="space-y-1.5">
        {provider.models.map((m) => {
          const key = targetKey(provider.id, m);
          return (
            <label key={m} className="flex cursor-pointer items-center gap-2 text-sm text-zinc-800">
              <input
                type="checkbox"
                checked={selected.has(key)}
                onChange={() => onToggle(provider.id, m)}
                className="h-4 w-4 accent-violet-600"
              />
              <span className="truncate font-mono text-xs">{m}</span>
            </label>
          );
        })}
        {provider.models.length === 0 && <p className="text-xs text-zinc-600">no models</p>}
      </div>
    </Card>
  );
}

/**
 * Model selection shared by the run builder and the playground.
 * Configured providers render as selectable cards; unconfigured providers are
 * collapsed into a single muted row (expandable) so a fresh clone without keys
 * is not greeted by eight dead panels.
 */
export default function ModelPicker({
  providers,
  selected,
  onToggle,
}: {
  providers: ProviderStatus[];
  selected: Set<string>;
  onToggle: (provider: string, model: string) => void;
}) {
  const [showUnavailable, setShowUnavailable] = useState(false);
  const available = providers.filter(isEnabled);
  const unavailable = providers.filter((p) => !isEnabled(p));

  if (providers.length === 0) {
    return <p className="text-sm text-zinc-9000">No providers registered.</p>;
  }

  return (
    <div className="space-y-3">
      {available.map((p) => (
        <ProviderCard key={p.id} provider={p} selected={selected} onToggle={onToggle} />
      ))}
      {unavailable.length > 0 && (
        <Card className="border-dashed p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-zinc-9000">
              <span className="font-medium text-zinc-500">
                {unavailable.length} provider{unavailable.length === 1 ? "" : "s"} not configured
              </span>{" "}
              — add keys in <code className="font-mono text-zinc-500">.env</code> to enable
            </p>
            <button
              type="button"
              onClick={() => setShowUnavailable((v) => !v)}
              aria-expanded={showUnavailable}
              className="shrink-0 rounded border border-zinc-200 px-2 py-0.5 text-[11px] text-zinc-700 transition hover:border-zinc-500 hover:text-zinc-900"
            >
              {showUnavailable ? "Hide" : "Show"}
            </button>
          </div>
          {showUnavailable && (
            <ul className="mt-3 space-y-2 border-t border-zinc-200 pt-3">
              {unavailable.map((p) => {
                const hint = envHintFor(p.id);
                return (
                  <li key={p.id} className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-mono text-zinc-500">{p.id}</span>
                    {hint && <span className="font-mono text-[11px] text-zinc-600">needs {hint}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
