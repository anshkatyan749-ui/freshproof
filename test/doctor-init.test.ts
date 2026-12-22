import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { runDoctor } from "../src/doctor.ts";
import { initProject, WORKFLOW_TEMPLATE } from "../src/init.ts";
import { makeTempDir, removeDir, writeFiles } from "./helpers.ts";

const GOOD_FILES: Record<string, string> = {
  "package.json": JSON.stringify({
    name: "good-app",
    scripts: { test: "vitest run" },
    engines: { node: ">=22" },
  }),
  "package-lock.json": "{}",
  "README.md": [
    "# Good App",
    "",
    "## Getting started",
    "",
    "```bash",
    "npm ci",
    "cp .env.example .env",
    "npm test",
    "```",
    "",
    "Set `API_URL` in `.env` before running the app.",
    "",
  ].join("\n"),
  ".env.example": "API_URL=https://example.com\n",
  "src/config.ts": "export const url = process.env.API_URL;\n",
  ".github/workflows/ci.yml": "name: ci\non: [push]\n",
};

test("doctor gives a clean bill of health to a well-documented repo", async () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, GOOD_FILES);
    const report = await runDoctor(dir);
    assert.equal(report.score, report.maxScore);
    const failing = report.checks.filter((c) => c.status === "warn" || c.status === "fail");
    assert.deepEqual(failing, []);
  } finally {
    removeDir(dir);
  }
});

test("doctor flags missing onboarding pieces", async () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, {
      "package.json": JSON.stringify({ name: "bad-app", scripts: {} }),
      "README.md": "# Bad App\n\nJust a description.\n",
      "src/config.ts": "export const a = process.env.STRIPE_SECRET;\nexport const b = process.env.DATABASE_URL;\n",
    });
    const report = await runDoctor(dir);
    assert.ok(report.score < report.maxScore);
    const byId = new Map(report.checks.map((c) => [c.id, c]));
    assert.equal(byId.get("quickstart")?.status, "warn");
    assert.equal(byId.get("install-step")?.status, "warn");
    assert.equal(byId.get("test-command")?.status, "warn");
    assert.equal(byId.get("lockfile")?.status, "warn");
    assert.equal(byId.get("runtime-pin")?.status, "warn");
    assert.equal(byId.get("env-example")?.status, "warn");
    assert.match(byId.get("env-example")?.detail ?? "", /STRIPE_SECRET/);
    assert.equal(byId.get("ci")?.status, "warn");
  } finally {
    removeDir(dir);
  }
});

test("init writes config, workflow and agent skill", async () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, {
      "package.json": JSON.stringify({ name: "app", scripts: { test: "vitest run" } }),
      "package-lock.json": "{}",
      "README.md": "# App\n\n## Getting started\n\n```bash\nnpm ci\nnpm test\n```\n",
    });
    const result = await initProject({ cwd: dir, workflow: true, skill: true });
    assert.ok(result.written.includes("freshproof.json"));
    assert.ok(result.written.includes(".github/workflows/freshproof.yml"));
    assert.ok(result.written.includes(".claude/skills/freshproof/SKILL.md"));
    assert.ok(result.written.includes(".agents/skills/freshproof/SKILL.md"));
    const config = JSON.parse(readFileSync(join(dir, "freshproof.json"), "utf8")) as {
      steps: string[];
      test: string;
      timeoutSec: number;
    };
    assert.deepEqual(config.steps, ["npm ci", "npm test"]);
    assert.equal(config.test, "npm test");
    assert.equal(config.timeoutSec, 300);
    assert.equal(readFileSync(join(dir, ".github/workflows/freshproof.yml"), "utf8"), WORKFLOW_TEMPLATE);
    assert.match(readFileSync(join(dir, ".claude/skills/freshproof/SKILL.md"), "utf8"), /^---\nname: freshproof/);

    const second = await initProject({ cwd: dir, workflow: true, skill: true });
    assert.equal(second.written.length, 0);
    assert.ok(second.skipped.length >= 4);
  } finally {
    removeDir(dir);
  }
});

test("init auto-detects steps when no README quickstart exists", async () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, {
      "package.json": JSON.stringify({ name: "app", scripts: { test: "vitest run" } }),
      "package-lock.json": "{}",
    });
    const result = await initProject({ cwd: dir });
    assert.deepEqual(result.config?.steps, ["npm ci", "npm test"]);
    assert.ok(existsSync(join(dir, "freshproof.json")));
    assert.ok(result.notes.some((n) => n.includes("auto-detected")));
  } finally {
    removeDir(dir);
  }
});
