import { TextDecoder } from "node:util";
import type { ChatRequest, ModelInfo, StreamEvent } from "../types.js";
import { modelsForProvider } from "./catalog.js";
import type { ProviderAdapter } from "./registry.js";

interface AnthropicStreamEvent {
  type?: string;
  message?: { usage?: { input_tokens?: number } };
  delta?: { text?: string; stop_reason?: string | null };
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { message?: string; type?: string };
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return err instanceof Error && err.name === "AbortError";
}

const MAX_ERROR_BODY = 500;
const DEFAULT_MODEL = "claude-sonnet-4-5";

function headers(): Record<string, string> {
  return {
    "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
    "anthropic-version": "2023-06-01",
    "content-type": "application/json",
  };
}

/** Anthropic Messages API adapter (nativeJsonSchema: false — schema is prompted). */
export function makeAnthropic(
  catalogModels: ModelInfo[] = modelsForProvider("anthropic"),
): ProviderAdapter {
  return {
    id: "anthropic",
    nativeJsonSchema: false,
    models: catalogModels,

    isConfigured(): boolean {
      return (process.env.ANTHROPIC_API_KEY ?? "") !== "";
    },

    async *stream(
      model: string,
      req: ChatRequest,
      signal?: AbortSignal,
    ): AsyncIterable<StreamEvent> {
      if (signal?.aborted) return;

      const body: Record<string, unknown> = {
        model,
        max_tokens: req.maxTokens ?? 1024,
        temperature: req.temperature,
        ...(req.system ? { system: req.system } : {}),
        messages: [{ role: "user", content: req.user }],
        stream: true,
      };

      let res: Response;
      try {
        res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: headers(),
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
        inputTokens: 0,
        finishReason: undefined as string | undefined,
        stopped: false,
        errorMessage: undefined as string | undefined,
      };

      const handlePayload = (payload: string): StreamEvent[] => {
        let data: AnthropicStreamEvent;
        try {
          data = JSON.parse(payload) as AnthropicStreamEvent;
        } catch {
          return [];
        }
        switch (data.type) {
          case "content_block_delta": {
            const text = data.delta?.text;
            return text ? [{ type: "delta", text }] : [];
          }
          case "message_start": {
            state.inputTokens = data.message?.usage?.input_tokens ?? 0;
            return [];
          }
          case "message_delta": {
            if (data.delta?.stop_reason) state.finishReason = data.delta.stop_reason;
            const outputTokens = data.usage?.output_tokens;
            if (outputTokens === undefined) return [];
            return [
              {
                type: "usage",
                usage: {
                  inputTokens: state.inputTokens,
                  outputTokens,
                  source: "provider",
                },
              },
            ];
          }
          case "message_stop": {
            state.stopped = true;
            return [];
          }
          case "error": {
            state.errorMessage =
              data.error?.message ?? "Anthropic stream error";
            return [];
          }
          default:
            return [];
        }
      };

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      try {
        outer: while (true) {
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
            if (state.stopped) {
              await reader.cancel().catch(() => undefined);
              break outer;
            }
            if (signal?.aborted) {
              await reader.cancel().catch(() => undefined);
              return;
            }
          }
        }
        if (!state.stopped) {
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

    async testConnection(model?: string): Promise<{ ok: boolean; message: string }> {
      const modelId = model ?? catalogModels[0]?.id ?? DEFAULT_MODEL;
      try {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: headers(),
          body: JSON.stringify({
            model: modelId,
            max_tokens: 1,
            messages: [{ role: "user", content: "hi" }],
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          return {
            ok: true,
            message: `Connected to anthropic (HTTP ${res.status})`,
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
          message: `Could not reach anthropic: ${errorMessage(err)}`,
        };
      }
    },
  };
}
