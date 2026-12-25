import { TextDecoder } from "node:util";
import type { ChatRequest, ModelInfo, StreamEvent, TokenUsage } from "../types.js";
import { modelsForProvider } from "./catalog.js";
import type { ProviderAdapter } from "./registry.js";

export interface OpenAICompatibleOptions {
  id: string;
  baseUrl: string;
  /** Env var holding the API key. Omit for key-less local servers (e.g. Ollama). */
  apiKeyEnv?: string;
  nativeJsonSchema: boolean;
  extraHeaders?: Record<string, string>;
  /** Defaults to the catalog models for `id`. */
  models?: ModelInfo[];
}

interface OpenAIChunkUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
  completion_tokens_details?: { reasoning_tokens?: number };
}

interface OpenAIChunk {
  choices?: Array<{
    delta?: { content?: string };
    finish_reason?: string | null;
  }>;
  usage?: OpenAIChunkUsage | null;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return err instanceof Error && err.name === "AbortError";
}

const MAX_ERROR_BODY = 500;

/**
 * Factory for every OpenAI-compatible chat-completions endpoint
 * (OpenAI itself, Groq, Mistral, OpenRouter, xAI, DeepSeek, Ollama...).
 */
export function makeOpenAICompatible(opts: OpenAICompatibleOptions): ProviderAdapter {
  const baseUrl = opts.baseUrl.replace(/\/+$/, "");
  const models = opts.models ?? modelsForProvider(opts.id);

  const apiKey = (): string =>
    opts.apiKeyEnv ? (process.env[opts.apiKeyEnv] ?? "") : "";

  return {
    id: opts.id,
    nativeJsonSchema: opts.nativeJsonSchema,
    models,

    isConfigured(): boolean {
      // Key-less endpoints (Ollama) are always "configured"; reachability
      // is reported by testConnection instead.
      return opts.apiKeyEnv ? apiKey() !== "" : true;
    },

    async *stream(
      model: string,
      req: ChatRequest,
      signal?: AbortSignal,
    ): AsyncIterable<StreamEvent> {
      if (signal?.aborted) return;

      const key = apiKey();
      const headers: Record<string, string> = {
        "content-type": "application/json",
        ...(opts.extraHeaders ?? {}),
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
      };

      const body: Record<string, unknown> = {
        model,
        messages: [
          ...(req.system ? [{ role: "system", content: req.system }] : []),
          { role: "user", content: req.user },
        ],
        temperature: req.temperature,
        max_tokens: req.maxTokens,
        stream: true,
      };
      // Ollama ignores/rejects stream_options; only send it with an API key.
      if (key && opts.id !== "ollama") {
        body.stream_options = { include_usage: true };
      }
      if (req.jsonSchema && opts.nativeJsonSchema) {
        body.response_format = {
          type: "json_schema",
          json_schema: {
            name: req.jsonSchema.name,
            schema: req.jsonSchema.schema,
            strict: !!req.jsonSchema.strict,
          },
        };
      }

      let res: Response;
      try {
        res = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers,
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

      let finishReason: string | undefined;

      const handlePayload = (payload: string): StreamEvent[] => {
        let chunk: OpenAIChunk;
        try {
          chunk = JSON.parse(payload) as OpenAIChunk;
        } catch {
          return [];
        }
        const events: StreamEvent[] = [];
        const choice = chunk.choices?.[0];
        if (choice?.finish_reason) finishReason = choice.finish_reason;
        const text = choice?.delta?.content;
        if (text) events.push({ type: "delta", text });
        if (chunk.usage) {
          const usage: TokenUsage = {
            inputTokens: chunk.usage.prompt_tokens ?? 0,
            outputTokens: chunk.usage.completion_tokens ?? 0,
            ...(chunk.usage.prompt_tokens_details?.cached_tokens !== undefined
              ? { cacheReadTokens: chunk.usage.prompt_tokens_details.cached_tokens }
              : {}),
            ...(chunk.usage.completion_tokens_details?.reasoning_tokens !== undefined
              ? { reasoningTokens: chunk.usage.completion_tokens_details.reasoning_tokens }
              : {}),
            source: "provider",
          };
          events.push({ type: "usage", usage });
        }
        return events;
      };

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let sawDone = false;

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
            if (payload === "[DONE]") {
              sawDone = true;
              break outer;
            }
            for (const ev of handlePayload(payload)) yield ev;
            if (signal?.aborted) {
              await reader.cancel().catch(() => undefined);
              return;
            }
          }
        }

        if (!sawDone) {
          // Flush any trailing line not terminated by a newline.
          buffer += decoder.decode();
          const line = buffer.trimEnd();
          if (line.startsWith("data:")) {
            const payload = line.slice(5).trim();
            if (payload && payload !== "[DONE]") {
              for (const ev of handlePayload(payload)) yield ev;
            }
          }
        } else {
          await reader.cancel().catch(() => undefined);
        }
      } catch (err) {
        if (isAbortError(err, signal)) return;
        yield { type: "error", message: errorMessage(err) };
        return;
      }

      yield {
        type: "done",
        ...(finishReason ? { finishReason } : {}),
      };
    },

    async testConnection(_model?: string): Promise<{ ok: boolean; message: string }> {
      const key = apiKey();
      const headers: Record<string, string> = {
        ...(opts.extraHeaders ?? {}),
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
      };
      const ollamaHint =
        opts.id === "ollama"
          ? ` Is Ollama running? Start it with \`ollama serve\` and pull a model (e.g. \`ollama pull llama3.2\`).`
          : "";
      try {
        const res = await fetch(`${baseUrl}/models`, {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          return {
            ok: true,
            message: `Connected to ${opts.id} at ${baseUrl} (HTTP ${res.status})`,
          };
        }
        const text = await res.text().catch(() => "");
        return {
          ok: false,
          message: `HTTP ${res.status}: ${text.slice(0, 200)}${ollamaHint}`,
        };
      } catch (err) {
        return {
          ok: false,
          message: `Could not reach ${opts.id} at ${baseUrl}.${ollamaHint} (${errorMessage(err)})`,
        };
      }
    },
  };
}
