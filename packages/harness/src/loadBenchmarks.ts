/**
 * Benchmark discovery: load suite.yaml metadata + one-case-per-file YAML
 * definitions from a benchmarks directory tree, validating every case.
 */
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import type { BenchmarkCase, Suite } from "./types.js";

/** Zod schema for a case's validator block (unknown keys allowed). */
const validatorZodSchema = z
  .object({
    type: z.enum([
      "exact",
      "json_schema",
      "regex",
      "contains",
      "numeric_tolerance",
      "code_test",
      "latency",
    ]),
    strict: z.boolean().optional(),
    expected: z.unknown().optional(),
    pattern: z.string().optional(),
    tolerance: z.number().optional(),
    field: z.string().optional(),
    language: z.enum(["python", "javascript"]).optional(),
    tests: z.string().optional(),
  })
  .passthrough();

/** Zod schema for one benchmark case file (unknown keys allowed). */
export const caseZodSchema = z
  .object({
    id: z.string().min(1),
    suite: z.string().optional(),
    version: z.string(),
    difficulty: z.enum(["easy", "medium", "hard"]).optional(),
    description: z.string().optional(),
    prompt: z
      .object({
        system: z.string().optional(),
        user: z.string().min(1),
      })
      .passthrough(),
    fixtures: z.record(z.unknown()).optional(),
    schema: z.record(z.unknown()).optional(),
    validator: validatorZodSchema,
    repeats: z.number().int().positive().optional(),
    tags: z.array(z.string()).optional(),
  })
  .passthrough();

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Coerce an unknown YAML value to a string, with a fallback default. */
function asString(value: unknown, fallback: string): string {
  if (typeof value === "string") return value;
  if (value === undefined || value === null) return fallback;
  return String(value);
}

/**
 * Load all suites under `dir`. Each immediate subdirectory is a suite with
 * an optional suite.yaml ({id,title,description,metric}) and *.yaml case
 * files (one case per file). All validation errors are collected and thrown
 * as a single Error listing `file: reason` lines.
 */
export function loadBenchmarks(dir: string): Suite[] {
  if (!existsSync(dir)) {
    throw new Error(`Benchmarks directory does not exist: ${dir}`);
  }

  const errors: string[] = [];
  const suites: Suite[] = [];

  const suiteDirs = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  for (const dirName of suiteDirs) {
    const suiteDir = join(dir, dirName);
    const suiteYamlName = ["suite.yaml", "suite.yml"].find((name) =>
      existsSync(join(suiteDir, name)),
    );

    let meta: Record<string, unknown> = {};
    if (suiteYamlName) {
      const metaPath = join(suiteDir, suiteYamlName);
      try {
        const parsed: unknown = parseYaml(readFileSync(metaPath, "utf8"));
        if (isRecord(parsed)) meta = parsed;
        else if (parsed !== null && parsed !== undefined) {
          errors.push(`${metaPath}: suite metadata must be a mapping`);
        }
      } catch (err) {
        errors.push(
          `${metaPath}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const suiteId = asString(meta.id, dirName);
    const cases: BenchmarkCase[] = [];

    const caseFiles = readdirSync(suiteDir)
      .filter(
        (name) =>
          (/\.ya?ml$/i.test(name) && name !== "suite.yaml" && name !== "suite.yml"),
      )
      .sort();

    for (const fileName of caseFiles) {
      const filePath = join(suiteDir, fileName);
      let rawText: string;
      try {
        rawText = readFileSync(filePath, "utf8");
      } catch (err) {
        errors.push(
          `${filePath}: ${err instanceof Error ? err.message : String(err)}`,
        );
        continue;
      }

      let parsedCases: unknown;
      try {
        parsedCases = parseYaml(rawText);
      } catch (err) {
        errors.push(
          `${filePath}: invalid YAML: ${err instanceof Error ? err.message : String(err)}`,
        );
        continue;
      }

      const result = caseZodSchema.safeParse(parsedCases);
      if (!result.success) {
        for (const issue of result.error.issues) {
          const field = issue.path.join(".") || "(root)";
          errors.push(`${filePath}: ${field}: ${issue.message}`);
        }
        continue;
      }

      const data = result.data as Record<string, unknown>;
      const fixtures = isRecord(data.fixtures)
        ? Object.fromEntries(
            Object.entries(data.fixtures).map(([k, v]) => [k, String(v)]),
          )
        : undefined;
      cases.push({
        ...(data as unknown as BenchmarkCase),
        suite: asString(data.suite, suiteId),
        ...(fixtures ? { fixtures } : {}),
      } as BenchmarkCase);
    }

    cases.sort((a, b) => a.id.localeCompare(b.id));
    suites.push({
      id: suiteId,
      title: asString(meta.title, suiteId),
      description: asString(meta.description, ""),
      metric: asString(meta.metric, ""),
      cases,
    });
  }

  if (errors.length > 0) {
    throw new Error(
      `Failed to load benchmarks (${errors.length} error${errors.length === 1 ? "" : "s"}):\n${errors.join("\n")}`,
    );
  }

  suites.sort((a, b) => a.id.localeCompare(b.id));
  return suites;
}

/**
 * Locate the benchmarks/v1 directory: $BENCHMARKS_DIR first (resolved
 * relative to cwd), otherwise walk up from `start` (default cwd).
 */
export function findBenchmarksDir(start?: string): string {
  const envDir = process.env.BENCHMARKS_DIR;
  if (envDir) {
    const candidate = resolve(process.cwd(), envDir);
    if (isDirectory(candidate)) return candidate;
    throw new Error(
      `BENCHMARKS_DIR is set to "${envDir}" (${candidate}) but that directory does not exist`,
    );
  }

  let current = resolve(start ?? process.cwd());
  for (;;) {
    const nested = join(current, "benchmarks", "v1");
    if (isDirectory(nested)) return nested;
    if (
      basename(current) === "v1" &&
      basename(dirname(current)) === "benchmarks" &&
      isDirectory(current)
    ) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }

  throw new Error(
    `Could not find a benchmarks/v1 directory walking up from ${resolve(
      start ?? process.cwd(),
    )}. Set the BENCHMARKS_DIR environment variable to point at it.`,
  );
}
