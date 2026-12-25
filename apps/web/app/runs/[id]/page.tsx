import Link from "next/link";
import RunLive from "@/components/RunLive";
import { Badge, PageHeader, fmtDate } from "@/components/ui";
import { getRunChannel, getStoredRun } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function RunPage({ params }: { params: { id: string } }) {
  const stored = await getStoredRun(params.id).catch(() => null);
  const channelRun = !stored ? (getRunChannel(params.id)?.run ?? null) : null;
  const initialRun = stored ?? channelRun;
  const live = !initialRun && Boolean(getRunChannel(params.id));

  return (
    <div>
      <PageHeader
        title={initialRun?.label ?? "Run"}
        subtitle={
          initialRun
            ? `${initialRun.id} · ${fmtDate(initialRun.createdAt)}`
            : `run ${params.id}`
        }
      >
        {initialRun?.suites?.map((s) => (
          <Badge key={s} className="font-mono">
            {s}
          </Badge>
        ))}
        <Link
          href="/runs"
          className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100"
        >
          All runs
        </Link>
      </PageHeader>
      <RunLive runId={params.id} initialRun={initialRun} />
    </div>
  );
}
