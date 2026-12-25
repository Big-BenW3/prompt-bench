"use client";

import { useState } from "react";

type TestState =
  | { kind: "idle" }
  | { kind: "testing" }
  | { kind: "ok"; message: string }
  | { kind: "fail"; message: string };

export default function TestKeyButton({
  providerId,
  model,
}: {
  providerId: string;
  model?: string;
}) {
  const [state, setState] = useState<TestState>({ kind: "idle" });

  async function run() {
    setState({ kind: "testing" });
    try {
      const res = await fetch("/api/test-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: providerId, model }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
        error?: string;
      } | null;
      const message = data?.message ?? data?.error ?? `HTTP ${res.status}`;
      if (res.ok && data?.ok !== false) {
        setState({ kind: "ok", message });
      } else {
        setState({ kind: "fail", message });
      }
    } catch (err) {
      setState({
        kind: "fail",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={run}
        disabled={state.kind === "testing"}
        className="rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:border-emerald-500/60 hover:text-emerald-300 disabled:opacity-50"
      >
        {state.kind === "testing" ? "Testing…" : "Test"}
      </button>
      {state.kind === "ok" && (
        <span className="font-mono text-xs text-emerald-300">✓ {state.message}</span>
      )}
      {state.kind === "fail" && (
        <span className="font-mono text-xs text-red-300">✗ {state.message}</span>
      )}
    </span>
  );
}
