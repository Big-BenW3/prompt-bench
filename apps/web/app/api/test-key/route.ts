import { NextResponse } from "next/server";
import { getProviderById } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as {
      provider?: string;
      model?: string;
    } | null;
    const providerId = body?.provider;
    if (!providerId || typeof providerId !== "string") {
      return NextResponse.json({ ok: false, error: "provider is required" }, { status: 400 });
    }
    const provider = getProviderById(providerId);
    if (!provider) {
      return NextResponse.json(
        { ok: false, error: `unknown provider: ${providerId}` },
        { status: 404 },
      );
    }
    const testConnection = provider.testConnection as
      | ((model?: string) => unknown)
      | undefined;
    if (typeof testConnection !== "function") {
      return NextResponse.json({
        ok: true,
        message: `${providerId} has no testConnection; provider is registered`,
      });
    }
    const raw = await testConnection.call(provider, body.model);
    if (typeof raw === "boolean") {
      return NextResponse.json({
        ok: raw,
        message: raw ? `${providerId} connection ok` : `${providerId} connection failed`,
      });
    }
    const obj = (raw ?? {}) as Record<string, unknown>;
    const ok = Boolean(obj.ok ?? obj.success ?? true);
    const message =
      (typeof obj.message === "string" && obj.message) ||
      (typeof obj.error === "string" && obj.error) ||
      (ok ? `${providerId} connection ok` : `${providerId} connection failed`);
    return NextResponse.json({ ...obj, ok, message });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
