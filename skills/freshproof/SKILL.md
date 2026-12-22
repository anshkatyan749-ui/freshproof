---
name: freshproof
description: Verify that a repository still works from a fresh clone before finishing a task, and fix the onboarding (README quickstart, .env.example, setup scripts) when it doesn't. Use after changing dependencies, build or test scripts, environment variables, setup docs, lockfiles, or README quickstart steps, or before opening a PR that touches them.
---

# freshproof — prove the fresh clone still works

You changed how the project is set up, built, tested, or documented. Before you say the task is done, prove that someone who just cloned the repository can still get to green tests.

## When to run

- You edited `package.json` scripts, dependencies, lockfiles, `pyproject.toml`, `Cargo.toml`, `go.mod`, `Dockerfile`, `Makefile`, or any setup script.
- You added, removed, or renamed an environment variable or config file.
- You changed README or CONTRIBUTING quickstart or setup steps.
- The user asks whether a new contributor can run the project.
- Before opening a pull request that touches any of the above.

## Run it

```bash
npx freshproof            # or: freshproof, if installed
npx freshproof --json     # machine-readable report
npx freshproof doctor     # static audit only, executes nothing
```

Exit code `0` means a fresh clone is green. Exit code `1` means a newcomer gets stuck.

## What it does

1. **Warm baseline** — runs the test command in the current workspace.
2. **Fresh clone** — copies only what git would ship (tracked and untracked files, minus ignored ones like `node_modules/`, `.env`, `dist/`) into a temp directory, and scrubs your shell environment.
3. **Replay** — runs the setup commands from README/CONTRIBUTING (or `freshproof.json`) in order, then the test command.
4. **Diagnosis** — explains failures: missing env var, missing install step, missing tool, a gitignored file that only exists on your machine, runtime mismatch, and more.

## When it fails

1. Read the `diagnosis.evidence` and `diagnosis.suggestions` fields in `--json`, or the "Why it broke" section in the terminal output.
2. Fix the root cause in the repository's onboarding — never by weakening the check:
   - **Undocumented env var** → add it to `.env.example` with a placeholder, mention it in the README, and add `cp .env.example .env` to the quickstart if `.env` is needed.
   - **Missing install step** → add the install command (`npm ci`, `uv sync`, …) to the quickstart or `freshproof.json`.
   - **Gitignored file needed at runtime** → commit a template and add a step that copies it.
   - **Missing global tool** → document it as a prerequisite with install instructions, or make it a project dependency.
   - **Dev server in the quickstart** → leave it; freshproof skips long-running dev commands.
3. Re-run `npx freshproof` until it reports "Onboarding verified".
4. Do not make the verdict pass by deleting steps or adding `--no-test` unless the user asks. Tell the user what you changed.

## Rules

- Never put real secrets in `.env.example`; placeholders only.
- freshproof executes the repository's own setup commands. Do not run it against untrusted repositories without telling the user.
- If the warm baseline fails too, the workspace itself is broken — fix or install it first, then re-run.
- Keep `freshproof.json` in sync if you add steps that cannot live in the README.
