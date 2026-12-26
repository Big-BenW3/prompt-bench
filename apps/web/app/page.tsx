import Link from "next/link";
import TestKeyButton from "@/components/TestKeyButton";
import { Badge, Card, PageHeader, envHintFor, fmtDate, fmtPct, fmtUsd } from "@/components/ui";
import {
  getBenchmarksDir,
  getProviderStatus,
  getSuites,
  listRuns,
} from "@/lib/server";
import type { RunListItem } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const [suites, recentRuns] = await Promise.all([
    getSuites().catch(() => []),
    listRuns(50).catch(() => [] as RunListItem[]),
  ]);
  const providers = getProviderStatus();
  const benchmarksDir = await getBenchmarksDir().catch(() => null);
  const configuredCount = providers.filter((p) => p.configured).length;
  const totalCases = suites.reduce((n, s) => n + s.cases.length, 0);
  const stats = [
    { label: "Providers configured", value: configuredCount + "/" + providers.length },
    { label: "Benchmark suites", value: String(suites.length) },
    { label: "Test cases", value: String(totalCases) },
    { label: "Runs logged", value: recentRuns.length >= 50 ? "50+" : String(recentRuns.length) },
  ];

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle="Compare models against fixed benchmark suites. Everything runs on this machine against your own API keys."
      >
        <Link
          href="/playground"
          className="rounded-md bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-emerald-500"
        >
          Open playground
        </Link>
      </PageHeader>

      <Card className="mb-8 flex flex-wrap">
        {stats.map((s, i) => (
          <div key={s.label} className={"min-w-[150px] flex-1 px-4 py-3" + (i > 0 ? " border-l border-zinc-800" : "")}>
            <p className="text-[11px] tracking-wide text-zinc-500 uppercase">{s.label}</p>
            <p className="mt-0.5 font-display text-xl font-semibold text-zinc-50 tabular-nums">{s.value}</p>
          </div>
        ))}
      </Card>

      {/* Providers */}
      <h2 className="mb-3 text-sm font-medium tracking-wide text-zinc-400 uppercase">
        Providers
      </h2>
      {providers.length === 0 ? (
        <Card className="mb-8 p-4 text-sm text-zinc-400">
          No providers registered by the harness.
        </Card>
      ) : (
        <div className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {providers.map((p) => {
            const hint = envHintFor(p.id);
            return (
              <Card key={p.id} className="p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-zinc-100">{p.id}</span>
                  {p.configured ? (
                    <Badge tone="emerald">✓ configured</Badge>
                  ) : (
                    <Badge tone="zinc">not configured</Badge>
                  )}
                </div>
                {!p.configured && hint && (
                  <p className="mb-2 text-xs text-zinc-400">
                    Set <code className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-zinc-200">{hint}</code>{" "}
                    in <code className="font-mono text-zinc-200">.env</code> to enable.
                  </p>
                )}
                <p className="mb-3 truncate font-mono text-xs text-zinc-500" title={p.models.join(", ")}>
                  {p.models.length ? p.models.join(" · ") : "no models"}
                </p>
                <TestKeyButton providerId={p.id} model={p.models[0]} />
              </Card>
            );
          })}
        </div>
      )}

      {/* Suites */}
      <h2 id="suites" className="mb-3 text-sm font-medium tracking-wide text-zinc-400 uppercase">
        Benchmark suites
      </h2>
      {suites.length === 0 ? (
        <Card className="mb-8 border-amber-500/30 p-4 text-sm text-amber-200">
          <p className="font-medium">No benchmark suites found.</p>
          <p className="mt-1 text-amber-200/80">
            Make sure the <code className="font-mono">benchmarks/v1</code> directory exists in this
            repo, or point the <code className="font-mono">BENCHMARKS_DIR</code> environment variable
            at it
            {benchmarksDir ? (
              <>
                {" "}(currently: <code className="font-mono">{benchmarksDir}</code>)
              </>
            ) : (
              ""
            )}
            , then restart the dev server.
          </p>
        </Card>
      ) : (
        <div className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {suites.map((s) => (
            <Link key={s.id} href={`/suites/${encodeURIComponent(s.id)}`} className="block">
              <Card className="h-full p-4 transition hover:border-emerald-500/50 hover:bg-zinc-900">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-zinc-50">{s.id}</span>
                  <Badge tone="zinc" className="tabular-nums">
                    {s.cases.length} cases
                  </Badge>
                </div>
                <p className="text-sm font-medium text-zinc-200">{s.title}</p>
                <p className="mt-1 line-clamp-2 text-xs text-zinc-400">{s.description}</p>
                <p className="mt-3">
                  <Badge tone="emerald">{s.metric}</Badge>
                </p>
              </Card>
            </Link>
          ))}
        </div>
      )}

      {/* Recent runs */}
      <h2 className="mb-3 text-sm font-medium tracking-wide text-zinc-400 uppercase">
        Recent runs
      </h2>
      {recentRuns.length === 0 ? (
        <Card className="p-4 text-sm text-zinc-500">
          No runs yet. Pick a suite above and run your first benchmark.
        </Card>
      ) : (
        <Card className="divide-y divide-zinc-800">
          {recentRuns.slice(0, 10).map((run) => (
            <Link
              key={run.id}
              href={`/runs/${encodeURIComponent(run.id)}`}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm transition hover:bg-zinc-900"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium text-zinc-100">{run.label}</span>
                <span className="block truncate font-mono text-xs text-zinc-500">
                  {run.id} · {fmtDate(run.createdAt)}
                </span>
              </span>
              <span className="flex items-center gap-3 text-xs text-zinc-400">
                <span className="tabular-nums">{fmtPct(run.passRate)} pass</span>
                <span className="tabular-nums">{fmtUsd(run.totalCostUsd)}</span>
                <span className="hidden tabular-nums sm:inline">
                  {run.totalCases} results · {run.targetCount} targets
                </span>
              </span>
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}
