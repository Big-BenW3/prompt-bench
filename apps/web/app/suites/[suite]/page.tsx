import Link from "next/link";
import RunBuilder from "@/components/RunBuilder";
import { Badge, Card, PageHeader } from "@/components/ui";
import { getProviderStatus, getSuites } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function SuitePage({ params }: { params: { suite: string } }) {
  const suites = await getSuites().catch(() => []);
  const suite = suites.find((s) => s.id === params.suite);

  if (!suite) {
    return (
      <div>
        <PageHeader title={`Suite not found: ${params.suite}`} />
        <Card className="p-4 text-sm text-zinc-500">
          No suite with that id was loaded. Check{" "}
          <code className="font-mono text-zinc-800">BENCHMARKS_DIR</code> or restart the dev
          server from the repo root.{" "}
          <Link href="/" className="text-violet-600 hover:underline">
            Back to dashboard
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title={suite.title} subtitle={suite.description}>
        <Badge tone="emerald">{suite.metric}</Badge>
        <Badge className="tabular-nums">{suite.cases.length} cases</Badge>
      </PageHeader>
      <p className="mb-6 -mt-3 font-mono text-xs text-zinc-9000">
        suite: {suite.id}
      </p>
      <RunBuilder
        suiteId={suite.id}
        cases={suite.cases.map((c) => ({
          id: c.id,
          difficulty: c.difficulty,
          description: c.description,
          validatorType: c.validator.type,
          repeats: c.repeats,
        }))}
        providers={getProviderStatus()}
      />
    </div>
  );
}
