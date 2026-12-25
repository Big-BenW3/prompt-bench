# sandbox

Executes model-produced code against harness test code and reports a
pass/fail result. Implements the harness `CodeTestRunner` shape
(`{ language, code, tests, timeoutMs? } => Promise<{ pass, output }>`)
structurally — no harness import, Node builtins only.

## Modes

| | `subprocess` (default) | `docker` |
|---|---|---|
| When | `SANDBOX_MODE` unset or anything else | `SANDBOX_MODE=docker` |
| How | Writes `code + tests` to `main.py`/`main.js` in a fresh temp dir, spawns the interpreter there (`shell: false`, argv array), deletes the temp dir afterwards | `docker run --rm --network none --cpus 1 --memory 256m --cap-drop ALL -i --name <unique> python:3.12-alpine python -` (or `node:20-alpine node`), code fed via stdin |
| Isolation | None — same user/filesystem/network as the host process | Container: no network, no capabilities, CPU/memory capped |
| Trust level | Your own code on your own machine only | Untrusted/model-generated code, shared CI |

Both modes: 5s default timeout (`req.timeoutMs` overrides), child killed on
timeout (`taskkill /T` on Windows; Docker mode also `docker kill`s the named
container — killing the Docker CLI alone can orphan the container), combined
stdout+stderr capped at 8000 chars, stripped-down child environment (no API
keys; only `PATH` plus platform path vars — temp dirs, and on Windows also
`APPDATA`/`LOCALAPPDATA`/`USERPROFILE`, which the Windows Python install
manager needs to locate installs — plus `HOME` for the Docker CLI). A shell
is never used with the code string.

## Environment variables

| Variable | Values | Meaning |
|---|---|---|
| `SANDBOX_MODE` | `subprocess` (default) / `docker` | Execution mode, read per call |
| `PATH` | inherited | Used to locate `python`/`py`/`docker` (and passed to children) |

`detectRuntime()` probes for Python (`python`, then `py -3` on Windows),
Node (`process.execPath`), and Docker. Docker images are pulled on first
use, so the first Docker-mode run needs network access to pull
`python:3.12-alpine` / `node:20-alpine`; pre-pull them for offline runs.

## Security notes

- **Subprocess mode gives the executed code full same-user access** to the
  filesystem and network. Env stripping and `shell: false` prevent key
  leakage and shell injection, but they are not isolation. POSIX timeouts
  kill only the direct child (spawned `detached: false`); grandchildren may
  survive. Use Docker mode for untrusted or shared environments.
- **Docker mode is the safe default there**, but anyone who can run Docker
  can usually get host root via the daemon socket — restrict Docker group
  membership accordingly, and treat the images as pinned-by-tag only.
- Temp dirs are created under the OS temp dir and always removed
  (best-effort) after each run.

## Usage

```ts
import { runCodeTest, detectRuntime, sandboxCodeTestRunner } from "sandbox";

console.log(await detectRuntime()); // { python, node, docker, pythonCmd? }

// Direct use:
const result = await runCodeTest({
  language: "python",
  code: "def add(a, b):\n    return a + b",
  tests: "assert add(2, 3) == 5",
  timeoutMs: 5000,
});
// → { pass: true, output: "(no output)" }

// Wiring into the harness (`sandboxCodeTestRunner` is the same function):
runCases({ codeTest: sandboxCodeTestRunner });
```
