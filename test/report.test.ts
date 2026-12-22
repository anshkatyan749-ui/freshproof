import assert from "node:assert/strict";
import test from "node:test";
import { renderMarkdown, renderTerminal } from "../src/report.ts";
import type { RunReport } from "../src/types.ts";

const report: RunReport = {
  schemaVersion: 1,
  tool: { name: "freshproof", version: "0.1.0" },
  repo: { name: "widget", root: "/tmp/widget", commit: "abc1234", dirty: true, isGit: true },
  startedAt: "2026-12-22T00:00:00.000Z",
  durationMs: 1200,
  plan: {
    source: "readme",
    sourceLabel: 'README.md › "Getting started"',
    testCommand: "npm test",
    notes: ["Skipped 1 README command that cannot run in a fresh clone."],
    steps: [
      { command: "npm ci", kind: "setup", origin: "readme" },
      { command: "npm test", kind: "test", origin: "readme" },
    ],
  },
  warm: { ran: true, command: "npm test", ok: true, exitCode: 0, durationMs: 2100, outputTail: "" },
  cold: {
    ok: false,
    dir: null,
    kept: false,
    durationMs: 8300,
    failedStepIndex: 1,
    filesCopied: 12,
    steps: [
      { command: "npm ci", kind: "setup", origin: "readme", status: "passed", exitCode: 0, durationMs: 5400, outputTail: "" },
      {
        command: "npm test",
        kind: "test",
        origin: "readme",
        status: "failed",
        exitCode: 1,
        durationMs: 2900,
        outputTail: "Error: Missing required environment variable: API_BASE_URL\n    at loadConfig (src/config.ts:9:11)\n",
      },
    ],
  },
  hidden: [{ path: ".env", kind: "env" }],
  diagnosis: {
    code: "missing-env",
    title: "Missing environment variable: API_BASE_URL",
    summary: "`npm test` needs `API_BASE_URL`, but nothing in a fresh clone provides it.",
    evidence: [
      { label: "Required by code", detail: "src/config.ts:9 reads `API_BASE_URL`." },
      { label: "Hidden in your workspace", detail: "`.env` defines `API_BASE_URL`, but it is gitignored." },
    ],
    suggestions: ["Add `API_BASE_URL=` to `.env.example`.", "Document `API_BASE_URL` in the README quickstart."],
  },
  verdict: "works-on-my-machine",
  headline: "Works on your machine. Breaks on a fresh clone.",
};

test("terminal report includes the story, steps, diagnosis and fix", () => {
  const text = renderTerminal(report, false);
  assert.match(text, /freshproof 0\.1\.0 · widget @ abc1234\*/);
  assert.match(text, /WARM\s+✓ npm test/);
  assert.match(text, /COLD\s+✗ npm test/);
  assert.match(text, /✓\s+npm ci/);
  assert.match(text, /✗\s+npm test/);
  assert.match(text, /exit 1/);
  assert.match(text, /Works on your machine\. Breaks on a fresh clone\./);
  assert.match(text, /Missing environment variable: API_BASE_URL/);
  assert.match(text, /Hidden in your workspace/);
  assert.match(text, /Add `API_BASE_URL=` to `\.env\.example`\./);
  assert.match(text, /Note: Skipped 1 README command/);
});

test("terminal report honors color", () => {
  const plain = renderTerminal(report, false);
  const colored = renderTerminal(report, true);
  assert.ok(!plain.includes("\u001b["));
  assert.ok(colored.includes("\u001b["));
});

test("markdown report is PR-comment ready", () => {
  const md = renderMarkdown(report);
  assert.match(md, /### ❌ freshproof: Works on your machine\. Breaks on a fresh clone\./);
  assert.match(md, /\| 1 \| `npm ci` \| ✓ passed \|/);
  assert.match(md, /\| 2 \| `npm test` \| ✗ failed \(1\) \|/);
  assert.match(md, /#### Why it broke/);
  assert.match(md, /\*\*Hidden in your workspace:\*\*/);
  assert.match(md, /1\. Add `API_BASE_URL=` to `\.env\.example`\./);
  assert.match(md, /> Note: Skipped 1 README command/);
});
