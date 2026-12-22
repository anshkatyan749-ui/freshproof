import assert from "node:assert/strict";
import test from "node:test";
import { diagnoseFailure, type DiagnoseInput } from "../src/diagnose.ts";
import type { ProjectInfo } from "../src/detect.ts";
import type { Plan, StepResult, WarmResult } from "../src/types.ts";
import { makeTempDir, removeDir, writeFiles } from "./helpers.ts";

const project: ProjectInfo = {
  kind: "node",
  packageManager: "npm",
  lockfile: "package-lock.json",
  installCommand: "npm ci",
  testCommand: "npm test",
  testScript: "vitest run",
  runtimePin: null,
};

const plan: Plan = {
  source: "readme",
  sourceLabel: 'README.md › "Getting started"',
  steps: [],
  testCommand: "npm test",
  notes: [],
};

function step(overrides: Partial<StepResult>): StepResult {
  return {
    command: "npm test",
    kind: "test",
    origin: "readme",
    status: "failed",
    exitCode: 1,
    durationMs: 120,
    outputTail: "",
    ...overrides,
  };
}

function warm(overrides: Partial<WarmResult> = {}): WarmResult {
  return { ran: false, command: "npm test", ok: null, exitCode: null, durationMs: 0, outputTail: "", ...overrides };
}

function input(overrides: Partial<DiagnoseInput>): DiagnoseInput {
  return {
    cwd: "/nonexistent",
    project,
    plan,
    steps: [step({})],
    warm: warm(),
    hidden: [],
    originalEnv: {},
    readmeFile: "README.md",
    readmeText: "",
    envExampleFile: null,
    envExampleKeys: [],
    envRefs: [],
    timeoutSec: 300,
    ...overrides,
  };
}

test("diagnoses a missing env var hidden in a gitignored .env", () => {
  const dir = makeTempDir();
  writeFiles(dir, { ".env": "API_BASE_URL=https://api.example.com\n" });
  let d;
  try {
    d = diagnoseFailure(
      input({
        cwd: dir,
        steps: [
          step({ command: "npm ci", kind: "setup", status: "passed", exitCode: 0 }),
          step({ outputTail: "Error: Missing required environment variable: API_BASE_URL\n    at loadConfig (src/config.ts:9:11)" }),
        ],
        hidden: [{ path: ".env", kind: "env" }],
        envRefs: [{ name: "API_BASE_URL", file: "src/config.ts", line: 9 }],
        envExampleFile: ".env.example",
        envExampleKeys: ["LOG_LEVEL"],
        originalEnv: {},
        readmeText: "# App\n\n## Getting started\n\n```bash\nnpm ci\n```\n",
        warm: warm({ ran: true, ok: true, durationMs: 2100 }),
      })
    );
  } finally {
    removeDir(dir);
  }
  assert.ok(d);
  assert.equal(d.code, "missing-env");
  assert.equal(d.title, "Missing environment variable: API_BASE_URL");
  const labels = d.evidence.map((e) => e.label);
  assert.ok(labels.includes("Required by code"));
  assert.ok(labels.includes("Hidden in your workspace"));
  assert.ok(labels.includes("Undocumented"));
  assert.ok(labels.includes("Not in the README"));
  assert.ok(labels.includes("Warm workspace"));
  assert.ok(d.suggestions.some((s) => s.includes("API_BASE_URL=") && s.includes(".env.example")));
});

test("diagnoses a missing install step", () => {
  const d = diagnoseFailure(
    input({
      steps: [step({ outputTail: "Error: Cannot find module 'express'\nRequire stack:\n- /tmp/app.js" })],
    })
  );
  assert.ok(d);
  assert.equal(d.code, "missing-install");
  assert.ok(d.suggestions.some((s) => s.includes("npm ci")));
});

test("diagnoses a dependency still missing after install", () => {
  const d = diagnoseFailure(
    input({
      steps: [
        step({ command: "npm ci", kind: "setup", status: "passed", exitCode: 0 }),
        step({ outputTail: "Error: Cannot find module 'express'" }),
      ],
    })
  );
  assert.ok(d);
  assert.equal(d.code, "missing-dependency");
  assert.match(d.title, /express/);
});

test("diagnoses a missing global tool", () => {
  const d = diagnoseFailure(
    input({
      steps: [step({ command: "pnpm install", kind: "setup", outputTail: "sh: 1: pnpm: command not found" })],
    })
  );
  assert.ok(d);
  assert.equal(d.code, "missing-tool");
  assert.equal(d.title, "`pnpm` is not installed");
});

test("diagnoses a gitignored file that only exists on your machine", () => {
  const d = diagnoseFailure(
    input({
      steps: [step({ outputTail: "Error: ENOENT: no such file or directory, open 'secrets.json'" })],
      hidden: [{ path: "secrets.json", kind: "secret" }],
    })
  );
  assert.ok(d);
  assert.equal(d.code, "gitignored-file");
  assert.match(d.title, /secrets\.json/);
});

test("diagnoses a runtime version mismatch", () => {
  const d = diagnoseFailure(
    input({
      steps: [step({ outputTail: "npm ERR! code EBADENGINE\nnpm ERR! Unsupported engine: wanted: {\"node\":\">=22\"}" })],
      project: { ...project, runtimePin: { file: ".nvmrc", value: "22" } },
    })
  );
  assert.ok(d);
  assert.equal(d.code, "engine-mismatch");
  assert.ok(d.evidence.some((e) => e.detail.includes(".nvmrc")));
});

test("diagnoses a missing package.json script", () => {
  const d = diagnoseFailure(input({ steps: [step({ outputTail: 'npm ERR! Missing script: "test"' })] }));
  assert.ok(d);
  assert.equal(d.code, "missing-script");
});

test("diagnoses a timeout", () => {
  const d = diagnoseFailure(
    input({
      steps: [step({ command: "npm run dev", status: "timed_out", exitCode: null, durationMs: 300000 })],
      timeoutSec: 300,
    })
  );
  assert.ok(d);
  assert.equal(d.code, "timeout");
  assert.ok(d.suggestions.some((s) => s.includes("--timeout")));
});

test("falls back to the last output lines", () => {
  const d = diagnoseFailure(
    input({
      steps: [step({ outputTail: "AssertionError: expected 1 to equal 2\n    at Context.<anonymous> (test/a.test.ts:4:3)" })],
    })
  );
  assert.ok(d);
  assert.equal(d.code, "step-failed");
  assert.equal(d.title, "Tests fail on a fresh clone");
  assert.ok(d.evidence.some((e) => e.detail.includes("AssertionError")));
});

test("notes when the env template exists but the quickstart never copies it", () => {
  const d = diagnoseFailure(
    input({
      steps: [step({ outputTail: "Error: Missing required environment variable: API_BASE_URL" })],
      envExampleFile: ".env.example",
      envExampleKeys: ["API_BASE_URL"],
      envRefs: [{ name: "API_BASE_URL", file: "src/config.ts", line: 9 }],
    })
  );
  assert.ok(d);
  assert.equal(d.code, "missing-env");
  assert.ok(d.evidence.some((e) => e.label === "Never copied"));
  assert.ok(d.suggestions.some((s) => s.includes("cp .env.example .env")));
});
