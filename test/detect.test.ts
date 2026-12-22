import assert from "node:assert/strict";
import test from "node:test";
import { detectProject, findEnvExample, findEnvReferences, parseEnvKeys } from "../src/detect.ts";
import { makeTempDir, removeDir, writeFiles } from "./helpers.ts";

test("detects node project with npm ci and npm test", () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, {
      "package.json": JSON.stringify({ scripts: { test: "vitest run" } }),
      "package-lock.json": "{}",
      ".nvmrc": "22\n",
    });
    const project = detectProject(dir);
    assert.equal(project.kind, "node");
    assert.equal(project.packageManager, "npm");
    assert.equal(project.installCommand, "npm ci");
    assert.equal(project.testCommand, "npm test");
    assert.equal(project.runtimePin?.value, "22");
  } finally {
    removeDir(dir);
  }
});

test("uses pnpm when pnpm-lock.yaml exists", () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, {
      "package.json": JSON.stringify({ scripts: { test: "vitest" } }),
      "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
    });
    const project = detectProject(dir);
    assert.equal(project.packageManager, "pnpm");
    assert.equal(project.installCommand, "pnpm install");
    assert.equal(project.testCommand, "pnpm test");
  } finally {
    removeDir(dir);
  }
});

test("ignores the npm default test script", () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, {
      "package.json": JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }),
    });
    assert.equal(detectProject(dir).testCommand, null);
  } finally {
    removeDir(dir);
  }
});

test("detects python, go and rust projects", () => {
  const py = makeTempDir();
  const go = makeTempDir();
  const rs = makeTempDir();
  try {
    writeFiles(py, { "requirements.txt": "pytest\n", "tests/test_a.py": "def test_a(): pass\n" });
    assert.equal(detectProject(py).kind, "python");
    assert.equal(detectProject(py).testCommand, "pytest -q");
    assert.equal(detectProject(py).installCommand, "pip install -r requirements.txt");

    writeFiles(go, { "go.mod": "module example.com/x\n\ngo 1.24\n", "go.sum": "" });
    assert.equal(detectProject(go).kind, "go");
    assert.equal(detectProject(go).testCommand, "go test ./...");

    writeFiles(rs, { "Cargo.toml": "[package]\nname = \"x\"\n", "Cargo.lock": "" });
    assert.equal(detectProject(rs).kind, "rust");
    assert.equal(detectProject(rs).testCommand, "cargo test");
  } finally {
    removeDir(py);
    removeDir(go);
    removeDir(rs);
  }
});

test("parses env keys and finds the env template", () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, {
      ".env.example": "# comment\nAPI_URL=https://example.com\nexport DEBUG=1\nbad line\n",
    });
    assert.equal(findEnvExample(dir), ".env.example");
    assert.deepEqual(parseEnvKeys("# comment\nAPI_URL=https://example.com\nexport DEBUG=1\n\nEMPTY=\n"), ["API_URL", "DEBUG", "EMPTY"]);
  } finally {
    removeDir(dir);
  }
});

test("finds env references across languages and ignores node_modules", () => {
  const dir = makeTempDir();
  try {
    writeFiles(dir, {
      "src/app.ts": "const a = process.env.API_URL;\nconst b = import.meta.env.VITE_KEY;\n",
      "src/config.ts": "export function load(env = process.env) {\n  return env.DATABASE_URL;\n}\n",
      "main.py": "import os\nurl = os.environ.get('REDIS_URL')\n",
      "cmd/main.go": 'package main\nimport "os"\nfunc main() { os.Getenv("PORT_NUMBER") }\n',
      "node_modules/pkg/index.js": "process.env.SHOULD_NOT_APPEAR;\n",
      "README.md": "process.env.ALSO_NOT_COUNTED\n",
    });
    const refs = findEnvReferences(dir);
    const names = [...new Set(refs.map((r) => r.name))].sort();
    assert.deepEqual(names, ["API_URL", "DATABASE_URL", "PORT_NUMBER", "REDIS_URL", "VITE_KEY"]);
    assert.ok(!refs.some((r) => r.file.includes("node_modules")));
  } finally {
    removeDir(dir);
  }
});
