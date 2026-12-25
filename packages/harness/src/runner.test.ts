import { describe, expect, it } from "vitest";
import type { ProviderAdapter } from "./providers/registry.js";
import {
  computeCost,
  estimateUsage,
  makeRunId,
  renderPrompt,
  runCases,
  summarize,
} from "./runner.js";
import type { BenchmarkCase, CaseResult, ChatRequest } from "./types.js";

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

interface FakeConfig {
  nativeJsonSchema?: boolean;
  text?: string;
  firstDelayMs?: number;
}

/** Build a fake provider adapter that streams `text` in two chunks. */
function makeFakeProvider(config: FakeConfig = {}) {
  const state: { capturedReq?: ChatRequest; capturedModel?: string } = {};
  const fake = {
    id: "fake",
    nativeJsonSchema: config.nativeJsonSchema ?? false,
    models: [
      {
        id: "fake-1",
        provider: "fake",
        pricing: { inputPer1M: 2, outputPer1M: 4 },
      },
    ],
    isConfigured: () => true,
    testConnection: async () => true,
    stream: async function* (
      model: string,
      req: ChatRequest,
    ): AsyncGenerator<{ type: string; text?: string; usage?: unknown }> {
      state.capturedModel = model;
      state.capturedReq = req;
      const text = config.text ?? "hello";
      const half = Math.ceil(text.length / 2);
      await delay(config.firstDelayMs ?? 30);
      yield { type: "delta", text: text.slice(0, half) };
      await delay(10);
      yield { type: "delta", text: text.slice(half) };
      yield {
        type: "usage",
        usage: {
          inputTokens: 10,
          outputTokens: 2,
          source: "provider" as const,
        },
      };
      yield { type: "done" };
    },
  };
  const adapter = fake as unknown as ProviderAdapter;
  return { adapter, state };
}

function makeCase(overrides: Partial<BenchmarkCase> = {}): BenchmarkCase {
  return {
    id: "case-1",
    suite: "suite-1",
    version: "1.0.0",
    prompt: { user: "Say hello" },
    validator: { type: "exact", expected: "hello" },
    ...overrides,
  };
}

describe("computeCost", () => {
  it("falls back to input/output rates for cache and reasoning tokens", () => {
    const cost = computeCost(
      { inputPer1M: 1, outputPer1M: 2 },
      {
        inputTokens: 1_000_000,
        outputTokens: 1_000_000,
        cacheReadTokens: 1_000_000,
        reasoningTokens: 1_000_000,
        source: "provider",
      },
    );
    expect(cost).toBeCloseTo(1 + 2 + 1 + 2);
  });
});

describe("estimateUsage and renderPrompt", () => {
  it("estimates ~4 chars per token with a minimum of 1", () => {
    expect(estimateUsage("", "")).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      source: "estimated",
    });
    expect(estimateUsage("abcd", "abcdefgh").inputTokens).toBe(1);
    expect(estimateUsage("abcd", "abcdefgh").outputTokens).toBe(2);
  });

  it("substitutes fixtures into user and system, extras win", () => {
    const rendered = renderPrompt(
      makeCase({
        prompt: { system: "Be {{tone}}", user: "Hi {{name}}" },
        fixtures: { name: "Ada", tone: "brief" },
      }),
      { name: "Grace" },
    );
    expect(rendered.user).toBe("Hi Grace");
    expect(rendered.system).toBe("Be brief");
  });

  it("generates unique-ish run ids", () => {
    expect(makeRunId()).not.toBe(makeRunId());
  });
});

describe("runCases", () => {
  it("streams, times ttft, uses provider usage and computes cost", async () => {
    const { adapter, state } = makeFakeProvider({ text: "hello" });
    const results = await runCases({
      cases: [makeCase()],
      targets: [{ provider: "fake", model: "fake-1" }],
      providerResolver: () => adapter,
    });

    expect(results).toHaveLength(1);
    const result = results[0] as CaseResult;
    expect(result.pass).toBe(true);
    expect(result.output).toBe("hello");
    expect(result.ttftMs).not.toBeNull();
    expect(result.ttftMs as number).toBeLessThan(result.totalMs);
    expect(result.usage.source).toBe("provider");
    expect(result.usage.inputTokens).toBe(10);
    expect(result.usage.outputTokens).toBe(2);
    // 10 in @ $2/1M + 2 out @ $4/1M
    expect(result.costUsd).toBeCloseTo((10 * 2 + 2 * 4) / 1e6);
    expect(state.capturedReq?.temperature).toBe(0);
    expect(state.capturedModel).toBe("fake-1");
  });

  it("prompts for JSON when the provider lacks native schema support", async () => {
    const schema = {
      type: "object",
      properties: { answer: { type: "number" } },
      required: ["answer"],
    };
    const { adapter, state } = makeFakeProvider({
      nativeJsonSchema: false,
      text: "{\"answer\": 42}",
    });
    const results = await runCases({
      cases: [
        makeCase({
          validator: { type: "json_schema" },
          schema,
        }),
      ],
      targets: [{ provider: "fake", model: "fake-1" }],
      providerResolver: () => adapter,
    });

    const result = results[0] as CaseResult;
    expect(result.formatMode).toBe("prompted");
    expect(result.pass).toBe(true);
    expect(state.capturedReq?.jsonSchema).toBeUndefined();
    expect(state.capturedReq?.system).toContain(
      "Respond with ONLY a JSON object matching this JSON Schema",
    );
    expect(state.capturedReq?.system).toContain(JSON.stringify(schema));
  });

  it("uses native JSON schema when the provider supports it", async () => {
    const schema = {
      type: "object",
      properties: { answer: { type: "number" } },
      required: ["answer"],
    };
    const { adapter, state } = makeFakeProvider({
      nativeJsonSchema: true,
      text: "{\"answer\": 42}",
    });
    const results = await runCases({
      cases: [
        makeCase({
          validator: { type: "json_schema", strict: true },
          schema,
        }),
      ],
      targets: [{ provider: "fake", model: "fake-1" }],
      providerResolver: () => adapter,
    });

    const result = results[0] as CaseResult;
    expect(result.formatMode).toBe("native");
    expect(state.capturedReq?.jsonSchema).toEqual({
      name: "response",
      schema,
      strict: true,
    });
  });

  it("reports an error result for an unknown provider", async () => {
    const results = await runCases({
      cases: [makeCase()],
      targets: [{ provider: "nope", model: "x" }],
      providerResolver: () => undefined,
    });
    expect(results).toHaveLength(1);
    expect((results[0] as CaseResult).error).toContain("unknown provider");
    expect((results[0] as CaseResult).pass).toBe(false);
  });
});

describe("summarize", () => {
  function fakeResult(overrides: Partial<CaseResult>): CaseResult {
    return {
      caseId: "c1",
      suite: "s1",
      provider: "fake",
      model: "fake-1",
      repeat: 1,
      ttftMs: 10,
      totalMs: 100,
      output: "",
      usage: { inputTokens: 5, outputTokens: 5, source: "estimated" },
      costUsd: 0.001,
      pass: true,
      score: 1,
      details: [],
      formatMode: "none",
      startedAt: "2026-01-01T00:00:00.000Z",
      ...overrides,
    };
  }

  it("computes per-model stats with interpolated ttft percentiles", () => {
    const summary = summarize([
      fakeResult({ ttftMs: 10 }),
      fakeResult({ ttftMs: 20, pass: false, score: 0 }),
      fakeResult({ ttftMs: 30 }),
      fakeResult({ ttftMs: 40 }),
    ]);
    expect(summary.totalCases).toBe(4);
    expect(summary.passRate).toBeCloseTo(0.75);
    const model = summary.byModel[0] as (typeof summary.byModel)[number];
    expect(model.cases).toBe(4);
    expect(model.ttftP50Ms).toBeCloseTo(25);
    expect(model.ttftP95Ms).toBeCloseTo(38.5);
    expect(model.totalTokens).toBe(40);
    expect(model.totalCostUsd).toBeCloseTo(0.004);
  });

  it("returns null ttft percentiles when no ttft was recorded", () => {
    const summary = summarize([fakeResult({ ttftMs: null })]);
    expect(summary.byModel[0]?.ttftP50Ms).toBeNull();
    expect(summary.byModel[0]?.ttftP95Ms).toBeNull();
  });
});
