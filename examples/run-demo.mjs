#!/usr/bin/env node
// Replays the "works on my machine" story against examples/works-on-my-machine:
//
//   1. Copy the example to a temp dir and give it a local, gitignored .env —
//      the same state a developer's machine is usually in.
//   2. Run freshproof. Tests pass in the workspace and fail from a fresh clone,
//      and freshproof explains exactly why.
//   3. Fix .env.example and the README, then run freshproof again. Green.
//
// Usage: node examples/run-demo.mjs   (run `npm run build` first)

import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);
const cli = join(root, "dist", "cli.js");
const example = join(here, "works-on-my-machine");

if (!existsSync(cli)) {
  console.error("dist/cli.js not found. Run `npm run build` first.");
  process.exit(1);
}

const work = mkdtempSync(join(tmpdir(), "freshproof-demo-"));
const repo = join(work, "works-on-my-machine");
cpSync(example, repo, { recursive: true });
writeFileSync(join(repo, ".env"), "API_BASE_URL=https://api.example.com\nLOG_LEVEL=info\n");

function banner(text) {
  console.log("\n" + "─".repeat(74));
  console.log(text);
  console.log("─".repeat(74) + "\n");
}

function run(args) {
  const result = spawnSync(process.execPath, [cli, "--cwd", repo, "--no-color", ...args], { stdio: "inherit" });
  return result.status ?? 1;
}

try {
  banner("1 · On the author's machine (a local, gitignored .env is present)");
  const first = run([]);

  banner("2 · Now add the missing setting to .env.example and document it in the README");
  appendFileSync(join(repo, ".env.example"), "API_BASE_URL=https://api.example.com\n");
  const readmePath = join(repo, "README.md");
  const readme = readFileSync(readmePath, "utf8").replace(
    "cp .env.example .env\nnpm test",
    "# .env.example ships with a working API_BASE_URL placeholder; replace it with your own.\ncp .env.example .env\nnpm test"
  );
  writeFileSync(readmePath, readme);
  const second = run([]);

  console.log(`\nDemo finished: first run exited ${first}, second run exited ${second}.`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
