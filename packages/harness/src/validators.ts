/**
 * Output validators: score a model's raw text output against a case's
 * declared validator (exact, contains, regex, numeric, JSON Schema, code).
 */
import { Ajv2020 } from "ajv/dist/2020.js";
import type { ErrorObject } from "ajv/dist/2020.js";
import type {
  BenchmarkCase,
  CodeTestRunner,
  ValidatorResult,
} from "./types.js";

/** Collapse all whitespace runs to single spaces and trim the ends. */
function normalizeWhitespace(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

/** Truncate long strings for inclusion in detail messages. */
function truncate(text: string, max = 200): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Expected value: validator.expected, falling back to a case-level field. */
function expectedOf(caseDef: BenchmarkCase): unknown {
  if (caseDef.validator.expected !== undefined) return caseDef.validator.expected;
  return (caseDef as unknown as { expected?: unknown }).expected;
}

/** Render an expected value as comparable text. */
function expectedToString(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === undefined || value === null) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** Remove a surrounding markdown code fence, if the whole text is fenced. */
function stripFences(text: string): string {
  const trimmed = text.trim();
  const match = /^```[^\n]*\n?([\s\S]*?)\n?```$/.exec(trimmed);
  return match ? (match[1] ?? trimmed) : trimmed;
}

const LANGUAGE_ALIASES: Record<string, string[]> = {
  python: ["python", "python3", "py"],
  javascript: ["javascript", "js", "node"],
};

/**
 * Extract code from the first matching ``` fence in `output`.
 * Falls back to the whole (trimmed) output when there is no fence.
 */
export function extractCodeBlock(output: string, language?: string): string {
  interface Fence {
    lang: string;
    code: string;
  }
  const fences: Fence[] = [];
  const fenceRe = /```([A-Za-z0-9_+-]*)[^\S\n]*\n?([\s\S]*?)(?:```|$)/g;
  for (const m of output.matchAll(fenceRe)) {
    fences.push({ lang: (m[1] ?? "").toLowerCase(), code: m[2] ?? "" });
  }
  if (fences.length === 0) return output.trim();
  if (language) {
    const aliases = LANGUAGE_ALIASES[language.toLowerCase()] ?? [
      language.toLowerCase(),
    ];
    const match = fences.find((f) => aliases.includes(f.lang));
    if (match) return match.code.trim();
  }
  return (fences[0]?.code ?? output).trim();
}

/** Read a dotted field path ("a.b.0") out of a parsed JSON value. */
function readField(root: unknown, field: string): unknown {
  return field.split(".").reduce<unknown>((acc, segment) => {
    if (Array.isArray(acc)) return acc[Number(segment)];
    if (acc !== null && typeof acc === "object") {
      return (acc as Record<string, unknown>)[segment];
    }
    return undefined;
  }, root);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Strict-mode walk for json_schema: flag any object key that is not declared
 * in the corresponding schema's `properties` (only when properties exist).
 */
function collectAdditionalProperties(
  value: unknown,
  schema: unknown,
  path: string,
  out: string[],
): void {
  if (Array.isArray(value)) {
    const itemSchema = isRecord(schema) ? schema.items : undefined;
    value.forEach((item, i) =>
      collectAdditionalProperties(item, itemSchema, `${path}[${i}]`, out),
    );
    return;
  }
  if (!isRecord(value) || !isRecord(schema)) return;
  const properties = isRecord(schema.properties) ? schema.properties : undefined;
  if (properties) {
    for (const key of Object.keys(value)) {
      if (!(key in properties)) {
        out.push(`additional property "${key}" at ${path}`);
      }
    }
  }
  for (const [key, subValue] of Object.entries(value)) {
    const subSchema = properties?.[key];
    if (subSchema !== undefined) {
      collectAdditionalProperties(subValue, subSchema, `${path}.${key}`, out);
    }
  }
}

let ajvSingleton: InstanceType<typeof Ajv2020> | undefined;

/** Validate model output against the case's validator definition. */
export async function validateOutput(
  caseDef: BenchmarkCase,
  output: string,
  codeTest?: CodeTestRunner,
): Promise<ValidatorResult> {
  const validator = caseDef.validator;

  switch (validator.type) {
    case "exact": {
      const expectedRaw = expectedOf(caseDef);
      if (expectedRaw === undefined) {
        return {
          pass: false,
          score: 0,
          details: ["exact validator requires an expected value"],
        };
      }
      const expected = normalizeWhitespace(expectedToString(expectedRaw));
      const actual = normalizeWhitespace(output);
      const pass = actual === expected;
      return {
        pass,
        score: pass ? 1 : 0,
        details: pass
          ? ["Output matches expected exactly (whitespace-normalized)"]
          : [
              `Mismatch. Expected: ${JSON.stringify(truncate(expected))} ` +
                `Got: ${JSON.stringify(truncate(actual))}`,
            ],
      };
    }

    case "contains": {
      const expectedRaw = expectedOf(caseDef);
      const wanted: string[] =
        typeof expectedRaw === "string"
          ? [expectedRaw]
          : Array.isArray(expectedRaw)
            ? expectedRaw.map((v) => String(v))
            : [];
      if (wanted.length === 0) {
        return {
          pass: false,
          score: 0,
          details: ["contains validator requires an expected string or list of strings"],
        };
      }
      const missing = wanted.filter((needle) => !output.includes(needle));
      const pass = missing.length === 0;
      return {
        pass,
        score: pass ? 1 : 0,
        details: pass
          ? ["All expected substrings are present"]
          : missing.map((m) => `Missing substring: ${JSON.stringify(truncate(m))}`),
      };
    }

    case "regex": {
      const pattern = validator.pattern;
      if (!pattern) {
        return {
          pass: false,
          score: 0,
          details: ["regex validator requires a pattern"],
        };
      }
      let re: RegExp;
      try {
        re = new RegExp(pattern);
      } catch (err) {
        return {
          pass: false,
          score: 0,
          details: [`Invalid regex pattern: ${err instanceof Error ? err.message : String(err)}`],
        };
      }
      const pass = re.test(output);
      return {
        pass,
        score: pass ? 1 : 0,
        details: pass
          ? [`Output matches pattern /${pattern}/`]
          : [`Output does not match pattern /${pattern}/`],
      };
    }

    case "numeric_tolerance": {
      const expectedRaw = expectedOf(caseDef);
      const expected = typeof expectedRaw === "number" ? expectedRaw : Number(expectedRaw);
      if (expectedRaw === undefined || !Number.isFinite(expected)) {
        return {
          pass: false,
          score: 0,
          details: ["numeric_tolerance validator requires a numeric expected value"],
        };
      }
      const tolerance =
        validator.tolerance ?? Math.max(0.01, Math.abs(expected) * 0.01);

      let candidate: number | undefined;
      if (validator.field) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(stripFences(output)) as unknown;
        } catch (err) {
          return {
            pass: false,
            score: 0,
            details: [
              `Output is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
            ],
          };
        }
        const raw = readField(parsed, validator.field);
        const num = typeof raw === "string" ? Number(raw.replace(/,/g, "")) : Number(raw);
        if (raw !== undefined && raw !== null && Number.isFinite(num)) {
          candidate = num;
        }
        if (candidate === undefined) {
          return {
            pass: false,
            score: 0,
            details: [
              `Field "${validator.field}" missing or not numeric. Candidate: undefined vs expected ${expected}`,
            ],
          };
        }
      } else {
        const matches = [...output.matchAll(/-?\d[\d,]*(\.\d+)?/g)];
        const last = matches[matches.length - 1]?.[0];
        if (last !== undefined) {
          const num = Number(last.replace(/,/g, ""));
          if (Number.isFinite(num)) candidate = num;
        }
        if (candidate === undefined) {
          return {
            pass: false,
            score: 0,
            details: [`No numeric candidate found. Expected: ${expected}`],
          };
        }
      }

      const pass = Math.abs(candidate - expected) <= tolerance;
      return {
        pass,
        score: pass ? 1 : 0,
        details: [
          `Candidate ${candidate} vs expected ${expected} (tolerance ${tolerance}): ${
            pass ? "within tolerance" : "outside tolerance"
          }`,
        ],
      };
    }

    case "json_schema": {
      if (!caseDef.schema) {
        return { pass: false, score: 0, details: ["case has no schema"] };
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(stripFences(output)) as unknown;
      } catch (err) {
        return {
          pass: false,
          score: 0,
          details: [
            `Output is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
          ],
        };
      }

      ajvSingleton ??= new Ajv2020({ allErrors: true });
      const validate = ajvSingleton.compile(caseDef.schema);
      const valid = validate(parsed);
      const details: string[] = (validate.errors ?? []).map(
        (e: ErrorObject) => `${e.instancePath || "$"}: ${e.message ?? "invalid"}`,
      );

      if (validator.strict) {
        collectAdditionalProperties(parsed, caseDef.schema, "$", details);
      }

      const pass = valid && details.length === 0;
      return {
        pass,
        score: pass ? 1 : 0.4,
        details: pass ? ["Output matches JSON Schema"] : details,
      };
    }

    case "code_test": {
      if (!codeTest) {
        return {
          pass: false,
          score: 0,
          details: [
            "code_test validator requires a CodeTestRunner (wire packages/sandbox)",
          ],
        };
      }
      const code = extractCodeBlock(output, validator.language);
      try {
        const result = await codeTest({
          language: validator.language ?? "python",
          code,
          tests: validator.tests ?? "",
        });
        const trimmed =
          result.output.length > 1000
            ? `${result.output.slice(0, 1000)}…`
            : result.output;
        return {
          pass: result.pass,
          score: result.pass ? 1 : 0,
          details: [trimmed || (result.pass ? "Code tests passed" : "Code tests failed")],
        };
      } catch (err) {
        return {
          pass: false,
          score: 0,
          details: [
            truncate(err instanceof Error ? err.message : String(err), 1000),
          ],
        };
      }
    }

    case "latency": {
      return {
        pass: true,
        score: 1,
        details: ["latency probe — correctness not scored"],
      };
    }

    default: {
      const exhaustive: never = validator.type;
      return {
        pass: false,
        score: 0,
        details: [`Unknown validator type: ${String(exhaustive)}`],
      };
    }
  }
}
