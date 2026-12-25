import type { ChatRequest, ModelInfo, StreamEvent } from "../types.js";
import { modelsForProvider } from "./catalog.js";
import type { ProviderAdapter } from "./registry.js";

/** Rough token estimate: ~4 characters per token. */
function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Split text into ~3-word chunks. Joining the chunks reproduces the
 * input exactly (single spaces are re-added between chunks).
 */
function chunkWords(text: string): string[] {
  const words = text.split(" ");
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += 3) {
    const piece = words.slice(i, i + 3).join(" ");
    chunks.push(i + 3 < words.length ? `${piece} ` : piece);
  }
  return chunks;
}

/**
 * Deterministic offline provider for tests and dry runs.
 * `mock-echo` trickles out at 25ms/chunk; everything else is instant.
 */
export function makeMock(
  catalogModels: ModelInfo[] = modelsForProvider("mock"),
): ProviderAdapter {
  return {
    id: "mock",
    nativeJsonSchema: false,
    models: catalogModels,

    isConfigured(): boolean {
      return true;
    },

    async *stream(
      model: string,
      req: ChatRequest,
      signal?: AbortSignal,
    ): AsyncIterable<StreamEvent> {
      if (signal?.aborted) return;

      const text = req.jsonSchema
        ? `{"mock":true,"echo":${JSON.stringify(req.user.slice(0, 60))}}`
        : `mock response to: ${req.user.replace(/\s+/g, " ").slice(-160)}`;

      const delayMs = model === "mock-echo" ? 25 : 0;

      for (const piece of chunkWords(text)) {
        if (signal?.aborted) return;
        if (delayMs > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
        }
        if (signal?.aborted) return;
        yield { type: "delta", text: piece };
      }

      if (signal?.aborted) return;
      yield {
        type: "usage",
        usage: {
          inputTokens: estimateTokens(`${req.system ?? ""} ${req.user}`),
          outputTokens: estimateTokens(text),
          source: "estimated",
        },
      };
      yield { type: "done" };
    },

    async testConnection(_model?: string): Promise<{ ok: boolean; message: string }> {
      return { ok: true, message: "Mock provider is always available" };
    },
  };
}

/** Shared default instance (the registry builds its own from the catalog). */
export const mockProvider: ProviderAdapter = makeMock();
