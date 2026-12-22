<div align="center">

# freshproof

**Your tests pass on your machine. Do they pass on a fresh clone?**

`freshproof` replays your README quickstart in a clean copy of your repo — no `node_modules`, no `.env`, no shell exports — runs your tests, and tells you exactly where a new contributor would get stuck, and why.

[![ci](https://github.com/anshkatyan749-ui/freshproof/actions/workflows/ci.yml/badge.svg)](https://github.com/anshkatyan749-ui/freshproof/actions/workflows/ci.yml)
[![freshproof](https://github.com/anshkatyan749-ui/freshproof/actions/workflows/freshproof.yml/badge.svg)](https://github.com/anshkatyan749-ui/freshproof/actions/workflows/freshproof.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![node >= 20.11](https://img.shields.io/badge/node-%3E%3D20.11-339933.svg)](package.json)

</div>

---

## The problem

There is a gap between *"works on my machine"* and *"works on a fresh clone"*.

- The maintainer has a `.env` that has been in `.gitignore` since day one, a warm `node_modules`, and a couple of variables exported in their shell.
- The README says `npm install && npm test`, and it worked the last time anyone followed it — which was before the new environment variable was added.
- CI is green, but CI runs in a prepared runner with secrets already configured. It never follows the README.

So every new contributor spends their first 20 minutes hunting for an undocumented variable, and every AI coding agent that tries to set the project up hits the same wall. Maintainers answer the same "how do I run this?" issue forever.

`freshproof` closes the gap in one command.

## Quick start

```bash
npx freshproof                          # from npm
npx github:anshkatyan749-ui/freshproof  # or straight from GitHub
```

Run it in any repo (Node 20.11+, git, bash).

Or from source:

```bash
git clone https://github.com/anshkatyan749-ui/freshproof.git
cd freshproof
npm ci && npm run build
node dist/cli.js --cwd /path/to/your/repo
```

No configuration required: `freshproof` reads the setup commands from your README's quickstart section and auto-detects the test command. If there is no README quickstart yet, it falls back to sensible install and test commands for your stack.

To verify a checkout of this repository from a fresh clone (`freshproof` verifies itself):

```sh freshproof
npm ci
npm run build
npm test
```

## See it work

[`examples/works-on-my-machine`](examples/works-on-my-machine) is a tiny zero-dependency app whose `.env.example` is missing a setting its code requires. A developer's machine also has a local, gitignored `.env`, so `npm test` passes there. Run the demo:

```bash
npm run build && node examples/run-demo.mjs
```

**On the author's machine** — tests pass, but a newcomer would be stuck:

```text
freshproof 0.1.0 · works-on-my-machine
steps: README.md › "Getting started"

  WARM  ✓ npm test                              2.0s  passes in your workspace
  COLD  ✗ npm test                              6.2s  fails in a fresh clone

   1  ✓  npm install              4.2s
   2  ✓  cp .env.example .env     90ms
   3  ✗  npm test                 1.9s  exit 1
        test at test\config.test.ts:16:1
        ✖ app configuration resolves from .env (0.5021ms)
          Error: Missing required environment variable: API_BASE_URL

  ✗ Works on your machine. Breaks on a fresh clone.

  Why it broke
  Missing environment variable: API_BASE_URL
  `npm test` needs `API_BASE_URL`, but nothing in a fresh clone provides it.

  Required by code          src/config.ts:9 reads `API_BASE_URL`.
  Hidden in your workspace  `.env` defines `API_BASE_URL`, but it is gitignored — a fresh clone never gets it.
  Undocumented              `.env.example` does not list `API_BASE_URL`.
  Not in the README         The README never mentions `API_BASE_URL`.
  Warm workspace            `npm test` passes in your current workspace (2.0s) — something local is hiding this failure.

  Fix
  1. Add `API_BASE_URL=` to `.env.example` with a placeholder or comment.
  2. Document `API_BASE_URL` in the README quickstart.
```

**After adding the setting to `.env.example` and documenting it** — green:

```text
  WARM  ✓ npm test                              2.0s  passes in your workspace
  COLD  ✓ npm test                              5.9s  passes in a fresh clone

   1  ✓  npm install              4.1s
   2  ✓  cp .env.example .env     96ms
   3  ✓  npm test                 1.8s

  ✓ Onboarding verified — a new contributor is green in 5.9s.
```

`freshproof` verifies itself too — this is the actual output from this repository:

```text
freshproof 0.1.0 · freshproof @ 3923ea2
steps: freshproof.json

  WARM  ✓ npm test                              7.4s  passes in your workspace
  COLD  ✓ npm test                             18.0s  passes in a fresh clone

   1  ✓  npm ci              11.0s
   2  ✓  npm test             7.1s

  ✓ Onboarding verified — a new contributor is green in 18.0s.
```

## What it finds

When the fresh clone fails, `freshproof` reads the output of the failing step and the repo around it, then names the most likely cause with evidence:

| Diagnosis | Example |
|---|---|
| **Missing environment variable** | Names the variable, the `file:line` that reads it, whether it's in `.env.example`, whether the README mentions it, and whether only your local `.env` or shell defines it. |
| **Missing install step** | The quickstart runs `npm test` but never runs `npm ci` / `npm install`, so a fresh clone has no dependencies. |
| **Missing dependency** | Install ran, but a module is still not installed. |
| **Missing global tool** | `pnpm: command not found` — the quickstart assumes a tool that isn't installed by the repo. |
| **Gitignored file** | `secrets.json` / `.env` exists on your machine (and is ignored by git) but a fresh clone doesn't have it. |
| **Missing file / script** | A file the code reads or a `package.json` script the README calls doesn't exist in the repo. |
| **Runtime version mismatch** | `EBADENGINE` / unsupported Node version, with the repo's `.nvmrc` / `engines` pin if any. |
| **Timeout** | A step that never finishes (usually a dev server left in the quickstart). |
| **Port in use / network failure** | The step needs a local service or internet access that isn't documented. |

Every report is also available as Markdown (`--markdown`) or JSON (`--json`) for scripts, bots and agents.

## How it works

1. **Warm baseline** — runs your test command in your current workspace, with your environment. This is the "works on my machine" half.
2. **Clean copy** — copies only what git would ship (tracked and untracked files, minus anything ignored: `node_modules/`, `.env`, `dist/`, build caches, …) into a temporary directory. `HOME` is pointed at a temp directory and the environment is scrubbed: only `PATH`, temp dirs and OS essentials survive, so exported shell variables don't leak in.
3. **Replay** — runs the setup commands from the README quickstart (or `freshproof.json`, or `--step`) in order with a per-step timeout, then the test command. Long-running dev servers are skipped.
4. **Diagnose** — if a step fails, compares the failing output with the code, `.env.example`, the README, your workspace's ignored files and your environment, then explains what a new contributor is missing.

Nothing is uploaded anywhere. `freshproof` runs locally, needs no API key, and deletes the temporary clone unless you pass `--keep`.

## CI for onboarding

Run `freshproof` on every pull request. The action posts (and updates) a single PR comment with the warm/fresh verdict, writes the job summary, and fails if a fresh clone is broken.

```yaml
name: freshproof

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read
  pull-requests: write

jobs:
  fresh-clone:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      # If your project needs a specific runtime, set it up first:
      # - uses: actions/setup-node@v4
      #   with:
      #     node-version-file: .nvmrc

      - uses: anshkatyan749-ui/freshproof@v1
        with:
          # steps: "npm ci"        # optional: override the commands read from README
          # test: "npm test"       # optional: override the auto-detected test command
          timeout: "300"           # seconds allowed per step
```

Or generate the workflow with `freshproof init --workflow`.

| Input | Default | Description |
|---|---|---|
| `steps` | from README / `freshproof.json` | Setup commands, one per line |
| `test` | auto-detected | Test command to verify the clone |
| `timeout` | `300` | Seconds allowed per step |
| `comment` | `true` | Post/update the PR comment |
| `fail-on-error` | `true` | Fail the job when the fresh clone fails |

| Output | Description |
|---|---|
| `verdict` | `verified`, `works-on-my-machine`, `broken` or `setup-only` |
| `ok` | `true` when the fresh clone passed |
| `duration-ms` | Time to green on a fresh clone |

## Built for coding agents

The same failure that stops a new contributor stops an AI coding agent. `freshproof` ships an agent skill that teaches coding agents to verify and fix onboarding:

```bash
freshproof init --skill
```

writes the skill to `.claude/skills/freshproof/SKILL.md` and `.agents/skills/freshproof/SKILL.md` (source: [`skills/freshproof/SKILL.md`](skills/freshproof/SKILL.md)). The loop is:

1. The agent edits dependencies, scripts, env vars, or setup docs.
2. Before calling the task done, it runs `npx freshproof --json`.
3. If the fresh clone fails, it follows the diagnosis — adds the variable to `.env.example`, documents it, adds the missing install step — **without weakening the check**.
4. It re-runs until `freshproof` reports *Onboarding verified*.

Works with Claude Code, Cursor, Codex, Gemini CLI and any agent that can run a shell command.

## `freshproof doctor`

A static onboarding audit that executes nothing:

```text
$ freshproof doctor

freshproof doctor · acme/widgets

  ✓ README         README.md found
  ✓ Quickstart     3 runnable commands in README.md › "Getting started"
  ✓ Install step   Quickstart installs dependencies (npm ci)
  ✓ Test command   `npm test`
  ✓ Lockfile       package-lock.json committed
  ! Runtime pin    Runtime version is not pinned
                   Add .nvmrc or package.json#engines so contributors use the right version.
  ! Env template   2 env vars used in code missing from .env.example: DATABASE_URL, STRIPE_KEY
                   Add them with placeholder values so new contributors know what to fill in.
  ! Env docs       2 env vars not mentioned in the README: DATABASE_URL, STRIPE_KEY
                   Document required variables in the quickstart or link to .env.example.
  ✓ CI workflow    GitHub Actions workflow found
  · Local-only files  `.env` exists in your workspace but is gitignored
                   Make sure the quickstart explains how a new contributor creates them.

  Onboarding readiness: 6/9 (67%)
```

`freshproof doctor --strict` exits with code `1` if anything warns, so you can use it as a lightweight CI gate.

## Configuration

**`freshproof.json`** (optional — everything works without it):

```json
{
  "steps": ["npm ci", { "run": "npm run db:migrate", "cwd": "packages/api" }],
  "test": "npm test",
  "timeoutSec": 300,
  "env": { "NODE_ENV": "test" },
  "inheritEnv": ["DOCKER_HOST"],
  "warm": true,
  "readme": true
}
```

| Key | Default | What it does |
|---|---|---|
| `steps` | from README | Setup commands to run in order. Strings or `{ "run": "...", "cwd": "sub/dir" }`. |
| `test` | auto-detected | Test command. `null` disables the test step. |
| `timeoutSec` | `300` | Per-step timeout in seconds. |
| `env` | `{}` | Extra variables for the fresh clone. |
| `inheritEnv` | `[]` | Variables copied from your environment into the fresh clone. |
| `warm` | `true` locally, `false` in CI | Run the warm baseline. |
| `readme` | `true` | Set to `false` to ignore README commands. |

**CLI options:**

| Flag | What it does |
|---|---|
| `--step <cmd>` | Add a setup command (repeatable; overrides README/config) |
| `--test <cmd>` / `--no-test` | Override or disable the test step |
| `--timeout <seconds>` | Per-step timeout |
| `--warm` / `--no-warm` | Enable or disable the warm baseline |
| `--no-readme` | Ignore README/CONTRIBUTING commands |
| `--config <file>` | Use a different config file |
| `--env KEY=VALUE` / `--inherit KEY` | Environment controls for the fresh clone |
| `--shell <path>` | Shell used to run commands (default: `bash`, then `sh`) |
| `--keep` | Keep the temporary fresh clone for inspection |
| `-C, --cwd <dir>` | Repository directory (default: current directory) |
| `--json` / `--markdown` / `--out <file>` | Machine-readable output and file output |
| `--no-color` / `--color` | Control ANSI colors |

**How README commands are read:**

- Looks for a section whose heading matches *Quickstart*, *Getting started*, *Setup*, *Installation*, *Development*, *Running locally*, *From source*, and similar — and picks the most complete one.
- Reads fenced blocks tagged `bash`, `sh`, `shell`, `zsh`, `console`, `terminal` or `shellsession` (in prompt-style blocks, only lines starting with `$` count), plus unlabeled blocks that look like shell.
- Supports line continuations (`\`) and heredocs.
- Skips `git clone`, `cd` into the repo, `sudo`, lines with placeholders (`<your-key>`, `YOUR_TOKEN`, …), and long-running dev servers (`npm run dev`, `vite`, `uvicorn`, `docker compose up`, …).
- Want exact control? Tag a block with `freshproof` and only those blocks are used:

  ````markdown
  ```sh freshproof
  pnpm install --frozen-lockfile
  pnpm test
  ```
  ````

## Safety and limits

- **Trust model:** `freshproof` executes the repository's own setup commands and tests — the same trust as running that project's tests. Only run it on repositories you trust.
- **Isolation:** the fresh clone is a temporary copy with a temp `HOME` and a scrubbed environment. That is not an OS sandbox; for untrusted code, use a container or VM.
- **Not a replacement for CI:** CI proves the code works in a prepared runner. `freshproof` proves a newcomer can get to green from a clean clone using only what's in the repo.
- **Auto-detection:** install and test commands are detected for Node (npm, pnpm, yarn, bun), Python, Go, Rust, Ruby, PHP, Java and .NET. Anything else: set `steps` and `test` in `freshproof.json`.
- **Windows:** commands run through Git Bash (`bash.exe`) when present, then `sh`, then `cmd`.

## FAQ

**Does it modify my working tree?** Only the warm baseline runs in your workspace, and it only runs your test command. Everything else happens in a temp directory that is removed afterwards unless you pass `--keep`.

**What if my repo has no README quickstart?** `freshproof` falls back to auto-detected install and test commands for your stack, and tells you the README has no runnable quickstart. `freshproof init` writes an explicit `freshproof.json`.

**My quickstart needs Docker or a database. Can I use it?** Yes, as long as those are running on your machine — but remember a new contributor needs them too. Document prerequisites in the README; `freshproof` will flag the step that fails without them.

**Why do long-running dev commands get skipped?** A quickstart usually ends with `npm run dev`, which never exits. `freshproof` verifies setup and tests; it doesn't keep dev servers alive.

## Contributing

Issues and pull requests are welcome. Run `npm ci && npm run typecheck && npm test` before opening a PR — and `node dist/cli.js` to verify your change against a fresh clone.

## License

[MIT](LICENSE) © Ansh Katyan
