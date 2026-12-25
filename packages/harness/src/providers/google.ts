import { TextDecoder } from "node:util";
import type { ChatRequest, ModelInfo, StreamEvent } from "../types.js";
import { modelsForProvider } from "./catalog.js";
import type { ProviderAdapter } from "./registry.js";

interface GoogleChunk {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  error?: { message?: string; status?: string };
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return err instanceof Error && err.name === "AbortError";
}

const MAX_ERROR_BODY = 500;
const API_BASE = "https://generativelanguage.googleapis.com/v1beta";

/** Google Gemini adapter (nativeJsonSchema: false — JSON mode is only a mime hint). */
export function makeGoogle(
  catalogModels: ModelInfo[] = modelsForProvider("google"),
): ProviderAdapter {
  const apiKey = (): string => process.env.GOOGLE_API_KEY ?? "";

  return {
    id: "google",
    nativeJsonSchema: false,
    models: catalogModels,

    isConfigured(): boolean {
      return apiKey() !== "";
    },

    async *stream(
      model: string,
      req: ChatRequest,
      signal?: AbortSignal,
    ): AsyncIterable<StreamEvent> {
      if (signal?.aborted) return;

      const url = `${API_BASE}/models/${model}:streamGenerateContent?alt=sse&key=${apiKey()}`;
      const body: Record<string, unknown> = {
        ...(req.system
          ? { systemInstruction: { parts: [{ text: req.system }] } }
          : {}),
        contents: [{ parts: [{ text: req.user }] }],
        generationConfig: {
          temperature: req.temperature,
          maxOutputTokens: req.maxTokens,
          ...(req.jsonSchema ? { responseMimeType: "application/json" } : {}),
        },
      };

      let res: Response;
      try {
        res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          ...(signal ? { signal } : {}),
        });
      } catch (err) {
        if (isAbortError(err, signal)) return;
        yield { type: "error", message: errorMessage(err) };
        return;
      }

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        yield {
          type: "error",
          message: `HTTP ${res.status}: ${text.slice(0, MAX_ERROR_BODY)}`,
        };
        return;
      }
      if (!res.body) {
        yield { type: "error", message: `HTTP ${res.status}: empty response body` };
        return;
      }

      const state = {
        finishReason: undefined as string | undefined,
        errorMessage: undefined as string | undefined,
      };

      const handlePayload = (payload: string): StreamEvent[] => {
        let chunk: GoogleChunk;
        try {
          chunk = JSON.parse(payload) as GoogleChunk;
        } catch {
          return [];
        }
        if (chunk.error) {
          state.errorMessage = chunk.error.message ?? "Google stream error";
          return [];
        }
        const events: StreamEvent[] = [];
        const candidate = chunk.candidates?.[0];
        if (candidate?.finishReason) state.finishReason = candidate.finishReason;
        const parts = candidate?.content?.parts ?? [];
        const text = parts
          .map((p) => p.text ?? "")
          .join("");
        if (text) events.push({ type: "delta", text });
        if (chunk.usageMetadata) {
          events.push({
            type: "usage",
            usage: {
              inputTokens: chunk.usageMetadata.promptTokenCount ?? 0,
              outputTokens: chunk.usageMetadata.candidatesTokenCount ?? 0,
              source: "provider",
            },
          });
        }
        return events;
      };

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      try {
        while (true) {
          if (signal?.aborted) {
            await reader.cancel().catch(() => undefined);
            return;
          }
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let nl: number;
          while ((nl = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, nl).trimEnd();
            buffer = buffer.slice(nl + 1);
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (!payload) continue;
            for (const ev of handlePayload(payload)) yield ev;
            if (state.errorMessage !== undefined) {
              yield { type: "error", message: state.errorMessage };
              await reader.cancel().catch(() => undefined);
              return;
            }
            if (signal?.aborted) {
              await reader.cancel().catch(() => undefined);
              return;
            }
          }
        }

        buffer += decoder.decode();
        const line = buffer.trimEnd();
        if (line.startsWith("data:")) {
          const payload = line.slice(5).trim();
          if (payload) {
            for (const ev of handlePayload(payload)) yield ev;
            if (state.errorMessage !== undefined) {
              yield { type: "error", message: state.errorMessage };
              return;
            }
          }
        }
      } catch (err) {
        if (isAbortError(err, signal)) return;
        yield { type: "error", message: errorMessage(err) };
        return;
      }

      yield {
        type: "done",
        ...(state.finishReason ? { finishReason: state.finishReason } : {}),
      };
    },

    async testConnection(_model?: string): Promise<{ ok: boolean; message: string }> {
      const url = `${API_BASE}/models?key=${apiKey()}`;
      try {
        const res = await fetch(url, {
          method: "GET",
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          return {
            ok: true,
            message: `Connected to google (HTTP ${res.status})`,
          };
        }
        const text = await res.text().catch(() => "");
        return {
          ok: false,
          message: `HTTP ${res.status}: ${text.slice(0, 200)}`,
        };
      } catch (err) {
        return {
          ok: false,
          message: `Could not reach google: ${errorMessage(err)}`,
        };
      }
    },
  };
}
