import Link from "next/link";
import { Badge, Card, PageHeader, fmtDate, fmtPct, fmtUsd } from "@/components/ui";
import { listRuns } from "@/lib/server";
import type { RunListItem } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function RunsPage() {
  const runs: RunListItem[] = await listRuns(50).catch(() => []);

  return (
    <div>
      <PageHeader
        title="Runs"
        subtitle="Every benchmark and playground execution saved on this machine."
      />
      {runs.length === 0 ? (
        <Card className="p-4 text-sm text-zinc-500">
          No runs yet.{" "}
          <Link href="/" className="text-emerald-300 hover:underline">
            Pick a suite on the dashboard
          </Link>{" "}
          to run your first benchmark.
        </Card>
      ) : (
        <Card className="divide-y divide-zinc-800">
          {runs.map((run) => (
            <Link
              key={run.id}
              href={`/runs/${encodeURIComponent(run.id)}`}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm transition hover:bg-zinc-900"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium text-zinc-100">{run.label}</span>
                <span className="block truncate font-mono text-xs text-zinc-500">
                  {run.id} · {fmtDate(run.createdAt)}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                {(run.suites ?? []).slice(0, 2).map((s) => (
                  <Badge key={s} className="hidden font-mono sm:inline-flex">
                    {s}
                  </Badge>
                ))}
                <span className="text-xs text-zinc-400 tabular-nums">
                  {fmtPct(run.passRate)} pass
                </span>
                <span className="text-xs text-zinc-400 tabular-nums">
                  {fmtUsd(run.totalCostUsd)}
                </span>
                <span className="text-xs text-zinc-500 tabular-nums">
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
