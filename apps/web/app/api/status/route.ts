import { NextResponse } from "next/server";
import { getProviderStatus, getSuites } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const suites = await getSuites();
    return NextResponse.json({
      providers: getProviderStatus(),
      suites: suites.map((s) => ({
        id: s.id,
        title: s.title,
        description: s.description,
        metric: s.metric,
        caseCount: s.cases.length,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
