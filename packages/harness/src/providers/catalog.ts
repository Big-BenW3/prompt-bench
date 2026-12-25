import type { ModelInfo } from "../types.js";

/**
 * Built-in model catalog.
 *
 * Prices are approximate USD per 1M tokens — verify against each
 * provider's pricing page before relying on them for billing decisions.
 */
export const MODEL_CATALOG: ModelInfo[] = [
  // OpenAI
  {
    id: "gpt-4o-mini",
    provider: "openai",
    displayName: "GPT-4o mini",
    contextWindow: 128_000,
    pricing: { inputPer1M: 0.15, outputPer1M: 0.6 },
  },
  {
    id: "gpt-4o",
    provider: "openai",
    displayName: "GPT-4o",
    contextWindow: 128_000,
    pricing: { inputPer1M: 2.5, outputPer1M: 10.0 },
  },
  // Anthropic
  {
    id: "claude-sonnet-4-5",
    provider: "anthropic",
    displayName: "Claude Sonnet 4.5",
    contextWindow: 200_000,
    pricing: { inputPer1M: 3, outputPer1M: 15 },
  },
  {
    id: "claude-haiku-4-5",
    provider: "anthropic",
    displayName: "Claude Haiku 4.5",
    contextWindow: 200_000,
    pricing: { inputPer1M: 1, outputPer1M: 5 },
  },
  // Google
  {
    id: "gemini-2.5-flash",
    provider: "google",
    displayName: "Gemini 2.5 Flash",
    contextWindow: 1_048_576,
    pricing: { inputPer1M: 0.3, outputPer1M: 2.5 },
  },
  {
    id: "gemini-2.5-pro",
    provider: "google",
    displayName: "Gemini 2.5 Pro",
    contextWindow: 1_048_576,
    pricing: { inputPer1M: 1.25, outputPer1M: 10 },
  },
  // Groq (OpenAI-compatible)
  {
    id: "llama-3.3-70b-versatile",
    provider: "groq",
    displayName: "Llama 3.3 70B Versatile (Groq)",
    contextWindow: 131_072,
    pricing: { inputPer1M: 0.59, outputPer1M: 0.79 },
  },
  // Mistral (OpenAI-compatible)
  {
    id: "mistral-small-latest",
    provider: "mistral",
    displayName: "Mistral Small",
    contextWindow: 128_000,
    pricing: { inputPer1M: 0.2, outputPer1M: 0.6 },
  },
  // OpenRouter (OpenAI-compatible, routed model ids)
  {
    id: "openai/gpt-4o-mini",
    provider: "openrouter",
    displayName: "OpenAI GPT-4o mini (via OpenRouter)",
    contextWindow: 128_000,
    pricing: { inputPer1M: 0.15, outputPer1M: 0.6 },
  },
  {
    id: "anthropic/claude-sonnet-4-5",
    provider: "openrouter",
    displayName: "Anthropic Claude Sonnet 4.5 (via OpenRouter)",
    contextWindow: 200_000,
    pricing: { inputPer1M: 3, outputPer1M: 15 },
  },
  // xAI (OpenAI-compatible)
  {
    id: "grok-3-mini",
    provider: "xai",
    displayName: "Grok 3 Mini",
    contextWindow: 131_072,
    pricing: { inputPer1M: 0.3, outputPer1M: 0.5 },
  },
  // DeepSeek (OpenAI-compatible)
  {
    id: "deepseek-chat",
    provider: "deepseek",
    displayName: "DeepSeek Chat",
    contextWindow: 65_536,
    pricing: { inputPer1M: 0.27, outputPer1M: 1.1 },
  },
  // Ollama (local, free)
  {
    id: "llama3.2",
    provider: "ollama",
    displayName: "Llama 3.2 (Ollama)",
    contextWindow: 131_072,
    pricing: { inputPer1M: 0, outputPer1M: 0 },
  },
  {
    id: "qwen2.5:7b",
    provider: "ollama",
    displayName: "Qwen 2.5 7B (Ollama)",
    contextWindow: 32_768,
    pricing: { inputPer1M: 0, outputPer1M: 0 },
  },
  // Mock (deterministic, offline)
  {
    id: "mock-echo",
    provider: "mock",
    displayName: "Mock Echo",
    contextWindow: 8_192,
    pricing: { inputPer1M: 0, outputPer1M: 0 },
  },
  {
    id: "mock-fast",
    provider: "mock",
    displayName: "Mock Fast",
    contextWindow: 8_192,
    pricing: { inputPer1M: 0, outputPer1M: 0 },
  },
];

/** All catalog models belonging to a provider id. */
export function modelsForProvider(id: string): ModelInfo[] {
  return MODEL_CATALOG.filter((m) => m.provider === id);
}
