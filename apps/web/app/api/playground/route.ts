import { NextResponse } from "next/server";
import type { BenchmarkCase, RunTarget } from "harness";
import { createRunChannel, executeRunAwaited, makeRunIdSafe } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isRunTarget(v: unknown): v is RunTarget {
  if (!v || typeof v !== "object") return false;
  const t = v as Record<string, unknown>;
  return typeof t.provider === "string" && t.provider.length > 0 &&
    typeof t.model === "string" && t.model.length > 0;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as {
      system?: string;
      user?: string;
      targets?: unknown;
      temperature?: number;
    } | null;
    if (!body?.user || typeof body.user !== "string" || body.user.trim().length === 0) {
      return NextResponse.json({ error: "user prompt is required" }, { status: 400 });
    }
    if (!Array.isArray(body.targets) || body.targets.length === 0 || !body.targets.every(isRunTarget)) {
      return NextResponse.json(
        { error: "targets must be a non-empty array of {provider, model}" },
        { status: 400 },
      );
    }

    const benchmarkCase: BenchmarkCase = {
      id: "playground/custom",
      suite: "playground",
      version: "0.1.0",
      prompt: {
        system: typeof body.system === "string" && body.system.length > 0 ? body.system : undefined,
        user: body.user,
      },
      validator: { type: "latency" },
      repeats: 1,
    };

    const temperature =
      typeof body.temperature === "number" && Number.isFinite(body.temperature)
        ? body.temperature
        : undefined;

    const runId = await makeRunIdSafe();
    createRunChannel(runId);
    const run = await executeRunAwaited({
      runId,
      cases: [benchmarkCase],
      targets: body.targets as RunTarget[],
      repeats: 1,
      temperature,
      label: "Playground",
      suites: ["playground@0.1.0"],
    });

    return NextResponse.json(run);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
