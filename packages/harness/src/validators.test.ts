import { describe, expect, it } from "vitest";
import { extractCodeBlock, validateOutput } from "./validators.js";
import type { BenchmarkCase, CodeTestRunner, ValidatorDef } from "./types.js";

function makeCase(
  validator: ValidatorDef,
  extra: Partial<BenchmarkCase> = {},
): BenchmarkCase {
  return {
    id: "test-case",
    suite: "test-suite",
    version: "1.0.0",
    prompt: { user: "hello" },
    validator,
    ...extra,
  };
}

describe("exact", () => {
  it("passes when whitespace-normalized output matches", async () => {
    const result = await validateOutput(
      makeCase({ type: "exact", expected: "hello   world" }),
      "  hello\n world  ",
    );
    expect(result.pass).toBe(true);
    expect(result.score).toBe(1);
  });

  it("fails on mismatch and shows both sides", async () => {
    const result = await validateOutput(
      makeCase({ type: "exact", expected: "expected text" }),
      "different text",
    );
    expect(result.pass).toBe(false);
    expect(result.score).toBe(0);
    expect(result.details.join(" ")).toContain("expected text");
    expect(result.details.join(" ")).toContain("different text");
  });
});

describe("contains", () => {
  it("passes when all substrings are present", async () => {
    const result = await validateOutput(
      makeCase({ type: "contains", expected: ["foo", "bar"] }),
      "xx foo yy bar zz",
    );
    expect(result.pass).toBe(true);
  });

  it("fails and lists missing substrings", async () => {
    const result = await validateOutput(
      makeCase({ type: "contains", expected: ["foo", "missing"] }),
      "only foo here",
    );
    expect(result.pass).toBe(false);
    expect(result.details.join(" ")).toContain("missing");
  });
});

describe("regex", () => {
  it("passes when the pattern matches", async () => {
    const result = await validateOutput(
      makeCase({ type: "regex", pattern: "^\\d{4}-\\d{2}$" }),
      "2026-12",
    );
    expect(result.pass).toBe(true);
  });

  it("passes for an unanchored match", async () => {
    const result = await validateOutput(
      makeCase({ type: "regex", pattern: "\\d{4}-\\d{2}" }),
      "order 2026-12 placed",
    );
    expect(result.pass).toBe(true);
  });

  it("fails when the pattern does not match", async () => {
    const result = await validateOutput(
      makeCase({ type: "regex", pattern: "error-free" }),
      "there was an error",
    );
    expect(result.pass).toBe(false);
  });
});

describe("numeric_tolerance", () => {
  it("passes with the last number in plain text", async () => {
    const result = await validateOutput(
      makeCase({ type: "numeric_tolerance", expected: 42 }),
      "3 or maybe 42",
    );
    expect(result.pass).toBe(true);
  });

  it("handles thousands separators", async () => {
    const result = await validateOutput(
      makeCase({ type: "numeric_tolerance", expected: 1000 }),
      "total: 1,000",
    );
    expect(result.pass).toBe(true);
  });

  it("reads a JSON field when field is set", async () => {
    const result = await validateOutput(
      makeCase({ type: "numeric_tolerance", expected: 3.14, field: "value" }),
      "```json\n{\"value\": 3.14}\n```",
    );
    expect(result.pass).toBe(true);
  });

  it("fails outside tolerance and shows candidate vs expected", async () => {
    const result = await validateOutput(
      makeCase({ type: "numeric_tolerance", expected: 100 }),
      "the answer is 50",
    );
    expect(result.pass).toBe(false);
    const detail = result.details.join(" ");
    expect(detail).toContain("50");
    expect(detail).toContain("100");
  });
});

describe("json_schema", () => {
  const schema = {
    type: "object",
    properties: {
      name: { type: "string" },
      age: { type: "number" },
      address: {
        type: "object",
        properties: { city: { type: "string" } },
      },
    },
    required: ["name", "age"],
  };

  it("passes valid JSON", async () => {
    const result = await validateOutput(
      makeCase({ type: "json_schema" }, { schema }),
      "```json\n{\"name\": \"Ada\", \"age\": 36}\n```",
    );
    expect(result.pass).toBe(true);
    expect(result.score).toBe(1);
  });

  it("scores parseable-but-invalid output 0.4", async () => {
    const result = await validateOutput(
      makeCase({ type: "json_schema" }, { schema }),
      "{\"name\": \"Ada\"}",
    );
    expect(result.pass).toBe(false);
    expect(result.score).toBe(0.4);
    expect(result.details.join(" ")).toContain("age");
  });

  it("scores unparseable output 0", async () => {
    const result = await validateOutput(
      makeCase({ type: "json_schema" }, { schema }),
      "not json at all",
    );
    expect(result.pass).toBe(false);
    expect(result.score).toBe(0);
    expect(result.details[0]).toContain("Output is not valid JSON");
  });

  it("fails strict mode on undeclared extra properties (nested)", async () => {
    const result = await validateOutput(
      makeCase({ type: "json_schema", strict: true }, { schema }),
      "{\"name\": \"Ada\", \"age\": 36, \"address\": {\"city\": \"Paris\", \"zip\": \"75001\"}}",
    );
    expect(result.pass).toBe(false);
    expect(result.details.join(" ")).toContain('additional property "zip" at $.address');
  });

  it("fails when the case has no schema", async () => {
    const result = await validateOutput(
      makeCase({ type: "json_schema" }),
      "{}",
    );
    expect(result.pass).toBe(false);
    expect(result.details).toContain("case has no schema");
  });
});

describe("latency", () => {
  it("always passes without scoring correctness", async () => {
    const result = await validateOutput(makeCase({ type: "latency" }), "anything");
    expect(result.pass).toBe(true);
    expect(result.score).toBe(1);
    expect(result.details).toEqual(["latency probe — correctness not scored"]);
  });
});

describe("code_test", () => {
  it("fails without a runner with the wiring hint", async () => {
    const result = await validateOutput(
      makeCase({ type: "code_test", language: "python", tests: "assert f(1)" }),
      "```python\ndef f(x):\n    return x\n```",
    );
    expect(result.pass).toBe(false);
    expect(result.details).toEqual([
      "code_test validator requires a CodeTestRunner (wire packages/sandbox)",
    ]);
  });

  it("extracts fenced code and delegates to the runner", async () => {
    let seen:
      | { language: string; code: string; tests: string }
      | undefined;
    const runner: CodeTestRunner = async (req) => {
      seen = req;
      return { pass: true, output: "all tests passed" };
    };
    const result = await validateOutput(
      makeCase({ type: "code_test", language: "python", tests: "assert f(2) == 4" }),
      "Here you go:\n```python\ndef f(x):\n    return x * 2\n```",
      runner,
    );
    expect(result.pass).toBe(true);
    expect(result.details).toEqual(["all tests passed"]);
    expect(seen?.language).toBe("python");
    expect(seen?.tests).toBe("assert f(2) == 4");
    expect(seen?.code).toContain("def f(x):");
  });
});

describe("extractCodeBlock", () => {
  it("prefers the fence matching the requested language", () => {
    const output = "```javascript\nconst a = 1;\n```\n```python\nx = 1\n```";
    expect(extractCodeBlock(output, "python")).toBe("x = 1");
  });

  it("falls back to the whole output without fences", () => {
    expect(extractCodeBlock("just some code", "python")).toBe("just some code");
  });
});
