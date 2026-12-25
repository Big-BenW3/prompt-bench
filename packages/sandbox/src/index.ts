/**
 * prompt-bench sandbox — executes model-produced code against harness tests.
 *
 * SECURITY MODEL
 * --------------
 * - Default "subprocess" mode is a CONVENIENCE mode only. The code runs
 *   directly on the host, as the same OS user, with the same filesystem and
 *   network access as the benchmark process. It is only suitable for code
 *   you already trust (e.g. your own model outputs on your own machine).
 *   The child environment is stripped to a minimal allowlist and no shell
 *   is ever involved, but that is defense-in-depth, NOT isolation.
 * - "docker" mode (SANDBOX_MODE=docker) is the safe default for untrusted
 *   or shared use: no network, all Linux capabilities dropped, CPU/memory
 *   capped, one-shot container fed over stdin and removed on exit.
 * - Never spawn through a shell with the code string: every invocation uses
 *   spawn() with an argv array and shell:false, so code can never be
 *   reinterpreted by a shell. User code only ever travels as a temp file
 *   (subprocess mode) or as stdin bytes (docker mode).
 * - Timeouts kill the direct child process. On Windows the tree is killed
 *   via `taskkill /T`; on POSIX the child is spawned with detached:false,
 *   so grandchildren it spawns may outlive a SIGKILL of the direct child.
 *   Docker mode additionally `docker kill`s the named container on timeout.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

/** Mirrors the harness `CodeTestRunner` request shape (no harness import). */
export interface RunCodeTestRequest {
  language: "python" | "javascript";
  code: string;
  tests: string;
  timeoutMs?: number;
}

export interface RunCodeTestResult {
  pass: boolean;
  output: string;
}

/** Structurally identical to the harness `CodeTestRunner` type. */
export type CodeTestRunner = (
  req: RunCodeTestRequest,
) => Promise<RunCodeTestResult>;

export interface SandboxRuntime {
  python: boolean;
  node: boolean;
  docker: boolean;
  /** e.g. "python" or "py -3" on Windows. Present only when python is found. */
  pythonCmd?: string;
}

const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_OUTPUT_CHARS = 8_000;
/** Bound memory if a child spews output: keep only the first chunks. */
const MAX_COLLECTED_CHARS = 64_000;
const PROBE_TIMEOUT_MS = 5_000;
const KILL_GRACE_MS = 750;

const PYTHON_MISSING_MESSAGE =
  "Python interpreter not found. Install Python 3.10+ or set SANDBOX_MODE=docker.";
const NODE_MISSING_MESSAGE =
  "Node.js interpreter not found. Install Node.js 20+ or set SANDBOX_MODE=docker.";
const DOCKER_MISSING_MESSAGE =
  "Docker interpreter not found or unavailable. Install Docker and ensure it is running, or set SANDBOX_MODE=subprocess.";

// ---------------------------------------------------------------------------
// Environment allowlist: never inherit API keys / secrets into the child.
// ---------------------------------------------------------------------------

function minimalEnv(includeHome = false): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  if (process.env.PATH !== undefined) env.PATH = process.env.PATH;
  if (process.platform === "win32") {
    // TEMP/TMP for tempdir use; PATHEXT/SystemRoot so Windows can resolve
    // and load .exe interpreters without a shell. APPDATA/LOCALAPPDATA/
    // USERPROFILE are path-only vars the Windows Python install manager
    // needs to locate installs — without them `python` warns, tries to
    // self-update/download, and hangs (verified on Python 3.15).
    for (const key of [
      "TEMP",
      "TMP",
      "PATHEXT",
      "SystemRoot",
      "APPDATA",
      "LOCALAPPDATA",
      "USERPROFILE",
    ] as const) {
      if (process.env[key] !== undefined) env[key] = process.env[key];
    }
  } else if (process.env.TMPDIR !== undefined) {
    env.TMPDIR = process.env.TMPDIR;
  }
  if (includeHome) {
    // The docker CLI needs HOME/USERPROFILE to find its config and context.
    for (const key of ["HOME", "USERPROFILE"] as const) {
      if (process.env[key] !== undefined) env[key] = process.env[key];
    }
  }
  return env;
}

// ---------------------------------------------------------------------------
// Runtime probing (detectRuntime + cached lookups for the runners)
// ---------------------------------------------------------------------------

type PythonCandidate = { command: string; args: string[] };

function pythonCandidates(): PythonCandidate[] {
  if (process.platform === "win32") {
    return [
      { command: "python", args: [] },
      { command: "py", args: ["-3"] },
    ];
  }
  return [
    { command: "python", args: [] },
    { command: "python3", args: [] },
  ];
}

function formatPythonCmd(candidate: PythonCandidate): string {
  return candidate.args.length > 0
    ? `${candidate.command} ${candidate.args.join(" ")}`
    : candidate.command;
}

/** Spawn-and-check helper: true iff the command exits 0 within the probe timeout. */
function probeCommand(command: string, args: string[]): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (value: boolean): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      resolve(value);
    };
    let child: ChildProcess;
    try {
      child = spawn(command, args, {
        // Probe under (nearly) the same env the runners use, so a probe
        // can't succeed in conditions the real run would fail under.
        env: minimalEnv(true),
        shell: false,
        stdio: "ignore",
        windowsHide: true,
      });
    } catch {
      done(false);
      return;
    }
    timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // already gone
      }
      done(false);
    }, PROBE_TIMEOUT_MS);
    child.on("error", () => done(false));
    child.on("close", (code) => done(code === 0));
  });
}

async function findPythonCandidate(): Promise<PythonCandidate | null> {
  for (const candidate of pythonCandidates()) {
    // `py -3 --version` style probe for the Windows launcher candidate.
    if (await probeCommand(candidate.command, [...candidate.args, "--version"])) {
      return candidate;
    }
  }
  return null;
}

async function verifyNode(): Promise<boolean> {
  if (!process.execPath) return false;
  try {
    await access(process.execPath);
  } catch {
    return false;
  }
  return probeCommand(process.execPath, ["--version"]);
}

let cachedPythonCandidate: PythonCandidate | null | undefined;
let cachedDockerAvailable: boolean | undefined;

async function getPythonCandidate(): Promise<PythonCandidate | null> {
  if (cachedPythonCandidate === undefined) {
    cachedPythonCandidate = await findPythonCandidate();
  }
  return cachedPythonCandidate;
}

async function isDockerAvailable(): Promise<boolean> {
  if (cachedDockerAvailable === undefined) {
    cachedDockerAvailable = await probeCommand("docker", ["--version"]);
  }
  return cachedDockerAvailable;
}

/** Probe what this machine can actually run. Docker result is cached for runners. */
export async function detectRuntime(): Promise<SandboxRuntime> {
  const [pythonCandidate, node, docker] = await Promise.all([
    findPythonCandidate(),
    verifyNode(),
    probeCommand("docker", ["--version"]),
  ]);
  cachedPythonCandidate = pythonCandidate;
  cachedDockerAvailable = docker;
  const runtime: SandboxRuntime = {
    python: pythonCandidate !== null,
    node,
    docker,
  };
  if (pythonCandidate !== null) {
    runtime.pythonCmd = formatPythonCmd(pythonCandidate);
  }
  return runtime;
}

// ---------------------------------------------------------------------------
// Core spawn runner: array argv, no shell, timeout kill, capped capture.
// ---------------------------------------------------------------------------

interface SpawnOutcome {
  exitCode: number | null;
  rawOutput: string;
  timedOut: boolean;
  error: Error | null;
}

interface SpawnSpec {
  command: string;
  args: string[];
  cwd?: string;
  env: NodeJS.ProcessEnv;
  input?: string;
  timeoutMs: number;
  onTimeout?: () => void;
}

function terminateProcessTree(child: ChildProcess): void {
  if (process.platform === "win32" && child.pid !== undefined) {
    // Kill the whole tree; the code may have spawned grandchildren.
    try {
      const killer = spawn(
        "taskkill",
        ["/PID", String(child.pid), "/T", "/F"],
        { shell: false, stdio: "ignore", windowsHide: true },
      );
      killer.on("error", () => {
        try {
          child.kill("SIGKILL");
        } catch {
          // already gone
        }
      });
      return;
    } catch {
      // fall through to direct kill
    }
  }
  try {
    child.kill("SIGTERM");
  } catch {
    // already gone
  }
}

function runProcess(spec: SpawnSpec): Promise<SpawnOutcome> {
  return new Promise<SpawnOutcome>((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn(spec.command, spec.args, {
        cwd: spec.cwd,
        env: spec.env,
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        // Deliberately false: see the header note on the POSIX limitation.
        detached: false,
      });
    } catch (err) {
      resolve({
        exitCode: null,
        rawOutput: "",
        timedOut: false,
        error: err instanceof Error ? err : new Error(String(err)),
      });
      return;
    }

    const chunks: string[] = [];
    let storedChars = 0;
    const onData = (data: Buffer): void => {
      if (storedChars >= MAX_COLLECTED_CHARS) return;
      const text = data.toString("utf8");
      chunks.push(text);
      storedChars += text.length;
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    // Writing to a just-exited child's stdin must not crash the parent (EPIPE).
    child.stdin?.on("error", () => undefined);

    let settled = false;
    let timedOut = false;
    let spawnError: Error | null = null;
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    let errorTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = (exitCode: number | null): void => {
      if (settled) return;
      settled = true;
      if (timeoutTimer !== undefined) clearTimeout(timeoutTimer);
      if (killTimer !== undefined) clearTimeout(killTimer);
      if (errorTimer !== undefined) clearTimeout(errorTimer);
      resolve({
        exitCode,
        rawOutput: chunks.join(""),
        timedOut,
        error: spawnError,
      });
    };

    timeoutTimer = setTimeout(() => {
      timedOut = true;
      try {
        spec.onTimeout?.();
      } catch {
        // cleanup hooks must never break timeout handling
      }
      terminateProcessTree(child);
      killTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // already gone
        }
      }, KILL_GRACE_MS);
    }, spec.timeoutMs);

    child.on("error", (err) => {
      spawnError = err;
      // "close" normally follows "error"; resolve shortly if it never does.
      errorTimer = setTimeout(() => finish(null), 100);
    });
    child.on("close", (code) => finish(code));

    try {
      if (spec.input !== undefined) child.stdin?.write(spec.input);
      child.stdin?.end();
    } catch {
      // stdin already closed; the close/error path will settle the promise
    }
  });
}

// ---------------------------------------------------------------------------
// Result formatting
// ---------------------------------------------------------------------------

function normalizeTimeout(timeoutMs?: number): number {
  if (timeoutMs !== undefined && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    return Math.max(1, Math.floor(timeoutMs));
  }
  return DEFAULT_TIMEOUT_MS;
}

function formatOutput(rawOutput: string, timedOut: boolean, timeoutMs: number): string {
  let body = rawOutput.trim() || "(no output)";
  if (body.length > MAX_OUTPUT_CHARS) {
    const note = "\n…[output truncated]";
    body = body.slice(0, MAX_OUTPUT_CHARS - note.length) + note;
  }
  return timedOut ? `TIMEOUT after ${timeoutMs}ms\n${body}` : body;
}

function toResult(outcome: SpawnOutcome, timeoutMs: number): RunCodeTestResult {
  return {
    pass: outcome.exitCode === 0 && !outcome.timedOut && outcome.error === null,
    output: formatOutput(outcome.rawOutput, outcome.timedOut, timeoutMs),
  };
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isMissingBinaryError(err: Error): boolean {
  return (err as NodeJS.ErrnoException).code === "ENOENT";
}

// ---------------------------------------------------------------------------
// Subprocess mode (default): temp file + direct interpreter spawn
// ---------------------------------------------------------------------------

async function runInSubprocess(
  req: RunCodeTestRequest,
  timeoutMs: number,
): Promise<RunCodeTestResult> {
  const isPython = req.language === "python";

  let command: string;
  let prefixArgs: string[];
  let fileName: string;
  let missingMessage: string;

  if (isPython) {
    const candidate = await getPythonCandidate();
    if (candidate === null) {
      return { pass: false, output: PYTHON_MISSING_MESSAGE };
    }
    command = candidate.command;
    prefixArgs = [...candidate.args];
    fileName = "main.py";
    missingMessage = PYTHON_MISSING_MESSAGE;
  } else {
    if (!process.execPath) {
      return { pass: false, output: NODE_MISSING_MESSAGE };
    }
    try {
      await access(process.execPath);
    } catch {
      return { pass: false, output: NODE_MISSING_MESSAGE };
    }
    command = process.execPath;
    prefixArgs = [];
    fileName = "main.js";
    missingMessage = NODE_MISSING_MESSAGE;
  }

  let tempDir: string;
  try {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "prompt-bench-"));
  } catch (err) {
    return {
      pass: false,
      output: `Failed to create sandbox temp directory: ${describeError(err)}`,
    };
  }

  try {
    const filePath = path.join(tempDir, fileName);
    try {
      await writeFile(filePath, `${req.code}\n\n${req.tests}`, "utf8");
    } catch (err) {
      return {
        pass: false,
        output: `Failed to prepare sandbox script: ${describeError(err)}`,
      };
    }

    const outcome = await runProcess({
      command,
      args: [...prefixArgs, filePath],
      cwd: tempDir,
      env: minimalEnv(),
      timeoutMs,
    });

    if (outcome.error !== null) {
      if (isMissingBinaryError(outcome.error)) {
        return { pass: false, output: missingMessage };
      }
      const label = isPython ? "Python" : "Node.js";
      const detail = outcome.rawOutput.trim();
      return {
        pass: false,
        output:
          `Failed to start ${label} interpreter: ${outcome.error.message}` +
          (detail.length > 0 ? `\n${detail}` : ""),
      };
    }
    return toResult(outcome, timeoutMs);
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

// ---------------------------------------------------------------------------
// Docker mode (SANDBOX_MODE=docker): one-shot, locked-down container
// ---------------------------------------------------------------------------

let dockerNameCounter = 0;

function uniqueContainerName(): string {
  dockerNameCounter += 1;
  const random = Math.random().toString(36).slice(2, 8);
  return `prompt-bench-${process.pid}-${dockerNameCounter}-${random}`;
}

async function runInDocker(
  req: RunCodeTestRequest,
  timeoutMs: number,
): Promise<RunCodeTestResult> {
  if (!(await isDockerAvailable())) {
    return { pass: false, output: DOCKER_MISSING_MESSAGE };
  }

  const isPython = req.language === "python";
  const containerName = uniqueContainerName();
  // All spec'd flags, plus a unique --name so a timeout can `docker kill`
  // the container instead of orphaning a killed client's workload.
  const args = [
    "run",
    "--rm",
    "--network",
    "none",
    "--cpus",
    "1",
    "--memory",
    "256m",
    "--cap-drop",
    "ALL",
    "-i",
    "--name",
    containerName,
    isPython ? "python:3.12-alpine" : "node:20-alpine",
    ...(isPython ? ["python", "-"] : ["node"]),
  ];

  const outcome = await runProcess({
    command: "docker",
    args,
    env: minimalEnv(true),
    input: `${req.code}\n\n${req.tests}`,
    timeoutMs,
    onTimeout: () => {
      // Killing the docker CLI alone can leave the container running;
      // explicitly stop it (best-effort, fire-and-forget).
      try {
        const killer = spawn("docker", ["kill", containerName], {
          env: minimalEnv(true),
          shell: false,
          stdio: "ignore",
          windowsHide: true,
        });
        killer.on("error", () => undefined);
      } catch {
        // best-effort only
      }
    },
  });

  if (outcome.error !== null) {
    const detail = outcome.rawOutput.trim();
    return {
      pass: false,
      output:
        `Docker failed to start: ${outcome.error.message}` +
        (detail.length > 0 ? `\n${detail}` : ""),
    };
  }
  return toResult(outcome, timeoutMs);
}

// ---------------------------------------------------------------------------
// Public entry points
// ---------------------------------------------------------------------------

/**
 * Execute `code` + `tests` in the language's interpreter and report pass/fail.
 * Mode is selected per call via SANDBOX_MODE ("docker" vs default subprocess).
 */
export async function runCodeTest(
  req: RunCodeTestRequest,
): Promise<RunCodeTestResult> {
  const timeoutMs = normalizeTimeout(req.timeoutMs);
  const mode = (process.env.SANDBOX_MODE ?? "").trim().toLowerCase();
  if (mode === "docker") {
    return runInDocker(req, timeoutMs);
  }
  return runInSubprocess(req, timeoutMs);
}

/** Alias matching the harness `CodeTestRunner` shape, for direct wiring. */
export const sandboxCodeTestRunner: CodeTestRunner = runCodeTest;
