import type { ChatRequest, ModelInfo, StreamEvent } from "../types.js";
import { makeAnthropic } from "./anthropic.js";
import { modelsForProvider } from "./catalog.js";
import { makeGoogle } from "./google.js";
import { makeMock } from "./mock.js";
import { makeOpenAICompatible } from "./openaiCompatible.js";

/** Contract every provider adapter implements. */
export interface ProviderAdapter {
  id: string;
  nativeJsonSchema: boolean;
  models: ModelInfo[];
  isConfigured(): boolean;
  stream(
    model: string,
    req: ChatRequest,
    signal?: AbortSignal,
  ): AsyncIterable<StreamEvent>;
  testConnection(model?: string): Promise<{ ok: boolean; message: string }>;
}

/** All built-in providers, assembled from the catalog. */
export const providers: ProviderAdapter[] = [
  makeOpenAICompatible({
    id: "openai",
    baseUrl: "https://api.openai.com/v1",
    apiKeyEnv: "OPENAI_API_KEY",
    nativeJsonSchema: true,
  }),
  makeAnthropic(modelsForProvider("anthropic")),
  makeGoogle(modelsForProvider("google")),
  makeOpenAICompatible({
    id: "groq",
    baseUrl: "https://api.groq.com/openai/v1",
    apiKeyEnv: "GROQ_API_KEY",
    nativeJsonSchema: false,
  }),
  makeOpenAICompatible({
    id: "mistral",
    baseUrl: "https://api.mistral.ai/v1",
    apiKeyEnv: "MISTRAL_API_KEY",
    nativeJsonSchema: false,
  }),
  makeOpenAICompatible({
    id: "openrouter",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKeyEnv: "OPENROUTER_API_KEY",
    nativeJsonSchema: false,
    extraHeaders: {
      "HTTP-Referer": "https://github.com/prompt-bench",
      "X-Title": "prompt-bench",
    },
  }),
  makeOpenAICompatible({
    id: "xai",
    baseUrl: "https://api.x.ai/v1",
    apiKeyEnv: "XAI_API_KEY",
    nativeJsonSchema: false,
  }),
  makeOpenAICompatible({
    id: "deepseek",
    baseUrl: "https://api.deepseek.com/v1",
    apiKeyEnv: "DEEPSEEK_API_KEY",
    nativeJsonSchema: false,
  }),
  makeOpenAICompatible({
    id: "ollama",
    baseUrl: `${process.env.OLLAMA_BASE_URL ?? "http://localhost:11434"}/v1`,
    nativeJsonSchema: false,
  }),
  makeMock(modelsForProvider("mock")),
];

export function getProvider(id: string): ProviderAdapter | undefined {
  return providers.find((p) => p.id === id);
}

/** Providers whose credentials/local endpoint are available right now. */
export function configuredProviders(): ProviderAdapter[] {
  return providers.filter((p) => p.isConfigured());
}

/** Every catalog model across all providers. */
export function allModels(): ModelInfo[] {
  return providers.flatMap((p) => p.models);
}
