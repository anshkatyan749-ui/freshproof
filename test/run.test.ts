import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { runFreshproof } from "../src/run.ts";
import { makeGitRepo, makeTempDir, removeDir, writeFiles } from "./helpers.ts";

test("verifies a repo whose quickstart works from a fresh clone", async () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, {
      "README.md": "# App\n\n## Getting started\n\n```bash\nnode -e \"console.log('setup ok')\"\n```\n",
    });
    const report = await runFreshproof({ cwd: dir, test: "node -e \"process.exit(0)\"", warm: true });
    assert.equal(report.verdict, "verified");
    assert.equal(report.cold.ok, true);
    assert.equal(report.plan.source, "readme");
    assert.equal(report.cold.steps.length, 2);
    assert.equal(report.cold.steps[0]?.status, "passed");
    assert.equal(report.cold.steps[1]?.kind, "test");
    assert.equal(report.warm.ran, true);
    assert.equal(report.warm.ok, true);
    assert.equal(report.cold.dir, null);
    assert.equal(report.diagnosis, null);
    assert.match(report.headline, /Onboarding verified/);
  } finally {
    removeDir(dir);
  }
});

test("catches a workspace that only passes because of a gitignored .env", async () => {
  const dir = makeTempDir();
  try {
    const check =
      "node -e \"const fs=require('fs');const t=fs.existsSync('.env')?fs.readFileSync('.env','utf8'):'';if(!t.includes('API_URL')){console.error('Missing required environment variable: API_URL');process.exit(1)}\"";
    writeFiles(dir, {
      "README.md": "# App\n\n## Getting started\n\n```bash\ncp .env.example .env\n```\n",
      ".gitignore": ".env\nnode_modules/\n",
      ".env.example": "LOG_LEVEL=info\n",
      ".env": "API_URL=https://api.example.com\n",
    });
    const report = await runFreshproof({ cwd: dir, test: check, warm: true });
    assert.equal(report.verdict, "works-on-my-machine");
    assert.equal(report.cold.ok, false);
    assert.equal(report.warm.ok, true);
    assert.equal(report.diagnosis?.code, "missing-env");
    assert.equal(report.diagnosis?.title, "Missing environment variable: API_URL");
    assert.ok(report.diagnosis?.evidence.some((e) => e.label === "Hidden in your workspace"));
    assert.ok(report.diagnosis?.evidence.some((e) => e.label === "Undocumented"));
    assert.ok(report.hidden.some((h) => h.path === ".env"));
  } finally {
    removeDir(dir);
  }
});

test("reports a missing tool", async () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, {
      "README.md": "# App\n\n## Setup\n\n```bash\ndefinitely-not-a-real-tool-xyz --version\n```\n",
    });
    const report = await runFreshproof({ cwd: dir, noTest: true, warm: false });
    assert.equal(report.cold.ok, false);
    assert.equal(report.diagnosis?.code, "missing-tool");
    assert.match(report.diagnosis?.title ?? "", /definitely-not-a-real-tool-xyz/);
    assert.equal(report.verdict, "broken");
  } finally {
    removeDir(dir);
  }
});

test("times out a hanging step", async () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, { "README.md": "# App\n" });
    const report = await runFreshproof({
      cwd: dir,
      steps: ["node -e \"setTimeout(() => {}, 30000)\""],
      noTest: true,
      warm: false,
      timeoutSec: 1,
    });
    assert.equal(report.cold.ok, false);
    assert.equal(report.cold.steps[0]?.status, "timed_out");
    assert.equal(report.diagnosis?.code, "timeout");
  } finally {
    removeDir(dir);
  }
});

test("keeps the fresh clone when --keep is set", async () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, {
      "README.md": "# App\n\n## Getting started\n\n```bash\nnode -e \"console.log(1)\"\n```\n",
    });
    const report = await runFreshproof({ cwd: dir, test: "node -e \"process.exit(0)\"", warm: false, keep: true });
    assert.ok(report.cold.dir);
    assert.ok(existsSync(join(report.cold.dir, "README.md")));
    removeDir(dirname(report.cold.dir));
  } finally {
    removeDir(dir);
  }
});

test("runs config steps in a custom cwd", async () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, {
      "freshproof.json": JSON.stringify({
        steps: [{ run: "node -e \"require('fs').accessSync('marker.txt')\"", cwd: "sub" }],
        test: "node -e \"process.exit(0)\"",
        warm: false,
      }),
      "sub/marker.txt": "here\n",
    });
    const report = await runFreshproof({ cwd: dir });
    assert.equal(report.plan.source, "config");
    assert.equal(report.plan.steps[0]?.cwd, "sub");
    assert.equal(report.verdict, "verified");
  } finally {
    removeDir(dir);
  }
});

test("copies tracked and untracked files but not ignored ones from a git repo", async () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, {
      "README.md": "# App\n\n## Getting started\n\n```bash\nnode -e \"console.log('ok')\"\n```\n",
      ".gitignore": ".env\ndist/\n",
      "tracked.txt": "tracked\n",
    });
    await makeGitRepo(dir);
    writeFiles(dir, { "untracked.txt": "new\n", ".env": "SECRET=1\n", "dist/bundle.js": "x\n" });
    const report = await runFreshproof({ cwd: dir, noTest: true, warm: false, keep: true });
    assert.equal(report.repo.isGit, true);
    assert.ok(report.repo.commit);
    assert.equal(report.repo.dirty, true);
    assert.equal(report.cold.ok, true);
    assert.ok(report.cold.dir);
    const freshRoot = report.cold.dir;
    assert.ok(existsSync(join(freshRoot, "tracked.txt")));
    assert.ok(existsSync(join(freshRoot, "untracked.txt")));
    assert.ok(!existsSync(join(freshRoot, ".env")));
    assert.ok(!existsSync(join(freshRoot, "dist")));
    assert.ok(report.hidden.some((h) => h.path === ".env"));
    assert.ok(existsSync(join(freshRoot, "README.md")));
    assert.ok(readFileSync(join(freshRoot, "README.md"), "utf8").includes("Getting started"));
    removeDir(dirname(freshRoot));
  } finally {
    removeDir(dir);
  }
});
