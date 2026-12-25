import { NextResponse } from "next/server";
import type { BenchmarkCase, RunTarget } from "harness";
import {
  createRunChannel,
  getSuites,
  listRuns,
  makeRunIdSafe,
  startRunInBackground,
  suiteLabelsFor,
} from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isRunTarget(v: unknown): v is RunTarget {
  if (!v || typeof v !== "object") return false;
  const t = v as Record<string, unknown>;
  return typeof t.provider === "string" && t.provider.length > 0 &&
    typeof t.model === "string" && t.model.length > 0;
}

export async function GET() {
  try {
    const runs = await listRuns(50);
    return NextResponse.json(runs);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as {
      suiteId?: string;
      caseIds?: string[];
      targets?: unknown;
      repeats?: number;
      label?: string;
    } | null;
    if (!body) {
      return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
    }
    if (!Array.isArray(body.targets) || body.targets.length === 0 || !body.targets.every(isRunTarget)) {
      return NextResponse.json(
        { error: "targets must be a non-empty array of {provider, model}" },
        { status: 400 },
      );
    }
    if (!body.suiteId && (!Array.isArray(body.caseIds) || body.caseIds.length === 0)) {
      return NextResponse.json(
        { error: "suiteId or caseIds is required" },
        { status: 400 },
      );
    }

    const suites = await getSuites();
    let cases: BenchmarkCase[];

    if (body.suiteId) {
      const suite = suites.find((s) => s.id === body.suiteId);
      if (!suite) {
        return NextResponse.json({ error: `unknown suite: ${body.suiteId}` }, { status: 404 });
      }
      cases = suite.cases;
      if (Array.isArray(body.caseIds) && body.caseIds.length > 0) {
        const wanted = new Set(body.caseIds);
        cases = cases.filter((c) => wanted.has(c.id));
      }
    } else {
      const wanted = new Set(body.caseIds as string[]);
      cases = suites.flatMap((s) => s.cases).filter((c) => wanted.has(c.id));
    }

    if (cases.length === 0) {
      return NextResponse.json({ error: "no matching cases found" }, { status: 400 });
    }

    const repeats =
      typeof body.repeats === "number" && Number.isFinite(body.repeats) && body.repeats >= 1
        ? Math.floor(body.repeats)
        : undefined;

    const runId = await makeRunIdSafe();
    createRunChannel(runId);
    startRunInBackground({
      runId,
      cases,
      targets: body.targets as RunTarget[],
      repeats,
      label: body.label?.trim() ? body.label.trim() : (body.suiteId ?? `${cases.length} cases`),
      suites: suiteLabelsFor(cases),
    });

    return NextResponse.json({ runId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
