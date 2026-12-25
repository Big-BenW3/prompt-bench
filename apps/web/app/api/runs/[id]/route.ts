import { NextResponse } from "next/server";
import { getStoredRun, runFromChannel } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const stored = await getStoredRun(params.id).catch(() => null);
    if (stored) return NextResponse.json(stored);
    const live = runFromChannel(params.id);
    if (live) return NextResponse.json(live);
    return NextResponse.json({ error: `run not found: ${params.id}` }, { status: 404 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
