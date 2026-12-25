/**
 * Run persistence: a single `runs` table in SQLite (via node:sqlite)
 * storing each run's suites/targets/results/summary as JSON blobs.
 */
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { RunSummary, StoredRun } from "./types.js";

/** Lightweight metadata row for run listings. */
export interface RunMeta {
  id: string;
  createdAt: string;
  label: string;
  suites: string[];
  targetCount: number;
  totalCases: number;
  passRate: number;
  totalCostUsd: number;
}

/** Persistence handle for benchmark runs. */
export interface Store {
  saveRun(run: StoredRun): void;
  listRuns(limit?: number): RunMeta[];
  getRun(id: string): StoredRun | null;
  close(): void;
}

type Row = Record<string, unknown>;

function asString(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function parseJsonArray(value: unknown): string[] {
  try {
    const parsed: unknown = JSON.parse(asString(value) || "[]");
    return Array.isArray(parsed) ? parsed.map((v) => String(v)) : [];
  } catch {
    return [];
  }
}

function parseSummary(value: unknown): RunSummary {
  try {
    const parsed = JSON.parse(asString(value) || "{}") as Partial<RunSummary>;
    return {
      totalCases: typeof parsed.totalCases === "number" ? parsed.totalCases : 0,
      passRate: typeof parsed.passRate === "number" ? parsed.passRate : 0,
      totalCostUsd:
        typeof parsed.totalCostUsd === "number" ? parsed.totalCostUsd : 0,
      byModel: Array.isArray(parsed.byModel) ? parsed.byModel : [],
    };
  } catch {
    return { totalCases: 0, passRate: 0, totalCostUsd: 0, byModel: [] };
  }
}

/**
 * Default DB location: `<repo-root>/data/app.db`, where the repo root is found by
 * walking up from cwd looking for `benchmarks/v1`. This keeps the CLI (cwd = repo
 * root) and the web UI (cwd = apps/web) sharing one database. Falls back to
 * ./data/app.db when no repo root is found.
 */
function defaultDbPath(): string {
  let dir = resolve(process.cwd());
  for (;;) {
    if (existsSync(join(dir, "benchmarks", "v1"))) {
      return join(dir, "data", "app.db");
    }
    const parent = dirname(dir);
    if (parent === dir) return "./data/app.db";
    dir = parent;
  }
}

/**
 * Open (creating if needed) the run store database.
 * Path resolution: explicit argument > $PROMPT_BENCH_DB > <repo-root>/data/app.db.
 */
export function openStore(path?: string): Store {
  const rawPath = path ?? process.env.PROMPT_BENCH_DB ?? defaultDbPath();
  const dbPath = rawPath === ":memory:" ? rawPath : resolve(rawPath);
  if (dbPath !== ":memory:") {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(
    `CREATE TABLE IF NOT EXISTS runs (
       id TEXT PRIMARY KEY,
       created_at TEXT,
       label TEXT,
       suites TEXT,
       targets TEXT,
       results TEXT,
       summary TEXT
     )`,
  );

  const insertStmt = db.prepare(
    `INSERT OR REPLACE INTO runs (id, created_at, label, suites, targets, results, summary)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );

  return {
    saveRun(run: StoredRun): void {
      insertStmt.run(
        run.id,
        run.createdAt,
        run.label,
        JSON.stringify(run.suites),
        JSON.stringify(run.targets),
        JSON.stringify(run.results),
        JSON.stringify(run.summary),
      );
    },

    listRuns(limit = 100): RunMeta[] {
      const safeLimit = Math.max(0, Math.floor(limit));
      const rows = db
        .prepare(
          `SELECT id, created_at, label, suites, targets, summary
           FROM runs ORDER BY created_at DESC LIMIT ${safeLimit}`,
        )
        .all() as Row[];
      return rows.map((row) => {
        const summary = parseSummary(row.summary);
        return {
          id: asString(row.id),
          createdAt: asString(row.created_at),
          label: asString(row.label),
          suites: parseJsonArray(row.suites),
          targetCount: parseJsonArray(row.targets).length,
          totalCases: summary.totalCases,
          passRate: summary.passRate,
          totalCostUsd: summary.totalCostUsd,
        };
      });
    },

    getRun(id: string): StoredRun | null {
      const row = db
        .prepare(`SELECT * FROM runs WHERE id = ?`)
        .get(id) as Row | undefined;
      if (!row) return null;
      return {
        id: asString(row.id),
        createdAt: asString(row.created_at),
        label: asString(row.label),
        suites: parseJsonArray(row.suites),
        targets: JSON.parse(asString(row.targets) || "[]") as StoredRun["targets"],
        results: JSON.parse(asString(row.results) || "[]") as StoredRun["results"],
        summary: parseSummary(row.summary),
      };
    },

    close(): void {
      db.close();
    },
  };
}
