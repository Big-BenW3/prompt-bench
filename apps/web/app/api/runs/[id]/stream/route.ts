import { getStoredRun, getRunChannel, subscribeRun } from "@/lib/server";
import type { RunEvent } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: { id: string } },
) {
  const encoder = new TextEncoder();
  const runId = params.id;
  let unsubscribe: (() => void) | undefined;
  let interval: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        } catch {
          closed = true;
        }
      };
      const finish = () => {
        if (closed) return;
        closed = true;
        if (interval) clearInterval(interval);
        unsubscribe?.();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      interval = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          finish();
        }
      }, 15000);

      const channel = getRunChannel(runId);
      if (channel) {
        // Subscribe first, then replay — no await in between, so nothing
        // can be missed, and the client dedupes by result key regardless.
        unsubscribe = subscribeRun(runId, (event: RunEvent) => {
          send(event);
          if (event.type === "done" || event.type === "error") finish();
        });
        for (const result of [...channel.results]) {
          send({ type: "result", result });
        }
        if (channel.done) {
          if (channel.run) send({ type: "done", run: channel.run });
          else if (channel.error) send({ type: "error", message: channel.error });
          else send({ type: "done" });
          finish();
        }
        return;
      }

      // No live channel (older run / server restarted): replay from store.
      let stored: Awaited<ReturnType<typeof getStoredRun>> = null;
      try {
        stored = await getStoredRun(runId);
      } catch {
        stored = null;
      }
      if (closed) return;
      if (stored) {
        for (const result of stored.results ?? []) {
          send({ type: "result", result });
        }
        send({ type: "done", run: stored });
      } else {
        send({ type: "error", message: `run not found: ${runId}` });
      }
      finish();
    },
    cancel() {
      closed = true;
      if (interval) clearInterval(interval);
      unsubscribe?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
