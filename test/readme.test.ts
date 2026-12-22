import assert from "node:assert/strict";
import test from "node:test";
import { classifyCommand, extractFromReadme } from "../src/readme.ts";

test("extracts commands from a Getting started section", () => {
  const md = [
    "# Widget",
    "",
    "Some intro.",
    "",
    "## Getting started",
    "",
    "```bash",
    "git clone https://github.com/acme/widget.git",
    "cd widget",
    "npm ci",
    "cp .env.example .env",
    "npm run dev",
    "```",
    "",
    "## Usage",
    "",
    "```bash",
    "widget --help",
    "```",
  ].join("\n");
  const result = extractFromReadme(md, "widget");
  assert.equal(result.section, "Getting started");
  assert.deepEqual(result.commands, ["npm ci", "cp .env.example .env"]);
  assert.deepEqual(result.devCommands, ["npm run dev"]);
  assert.ok(result.skipped.some((s) => s.command.includes("git clone")));
  assert.ok(result.skipped.some((s) => s.command === "cd widget"));
});

test("reads console blocks by prompt only", () => {
  const md = [
    "## Quickstart",
    "",
    "```console",
    "$ npm install",
    "added 120 packages in 3s",
    "$ npm test",
    "PASS src/app.test.ts",
    "```",
  ].join("\n");
  const result = extractFromReadme(md);
  assert.deepEqual(result.commands, ["npm install", "npm test"]);
});

test("skips placeholders and sudo commands", () => {
  const md = [
    "## Setup",
    "",
    "```sh",
    "export API_KEY=<your-api-key>",
    "sudo apt-get install -y postgresql",
    "npm install",
    "```",
  ].join("\n");
  const result = extractFromReadme(md);
  assert.deepEqual(result.commands, ["npm install"]);
  assert.equal(result.skipped.length, 2);
});

test("joins line continuations and heredocs", () => {
  const md = [
    "## Setup",
    "",
    "```bash",
    "npm install \\",
    "  --no-audit",
    "cat > .env <<EOF",
    "APP_ENV=local",
    "EOF",
    "```",
  ].join("\n");
  const result = extractFromReadme(md);
  assert.equal(result.commands.length, 2);
  assert.equal(result.commands[0], "npm install --no-audit");
  assert.ok(result.commands[1]?.includes("APP_ENV=local"));
});

test("prefers blocks tagged freshproof", () => {
  const md = [
    "## Getting started",
    "",
    "```bash",
    "npm install",
    "```",
    "",
    "## Exact steps",
    "",
    "```sh freshproof",
    "pnpm install --frozen-lockfile",
    "pnpm test",
    "```",
  ].join("\n");
  const result = extractFromReadme(md);
  assert.equal(result.section, "blocks tagged freshproof");
  assert.deepEqual(result.commands, ["pnpm install --frozen-lockfile", "pnpm test"]);
});

test("skips consumer-facing Installation sections that install the package itself", () => {
  const md = [
    "# slugify",
    "",
    "## Installation",
    "",
    "```bash",
    "npm install slugify",
    "```",
    "",
    "## Development",
    "",
    "```bash",
    "npm ci",
    "npm test",
    "```",
  ].join("\n");
  const result = extractFromReadme(md, "slugify", "slugify");
  assert.equal(result.section, "Development");
  assert.deepEqual(result.commands, ["npm ci", "npm test"]);
});

test("returns nothing when only a consumer Installation section exists", () => {
  const md = ["# slugify", "", "## Installation", "", "```bash", "npm install slugify", "```"].join("\n");
  const result = extractFromReadme(md, "slugify", "slugify");
  assert.equal(result.commands.length, 0);
});

test("returns nothing when no setup section exists", () => {
  const md = ["# Library", "", "## Usage", "", "```js", "lib.run()", "```"].join("\n");
  const result = extractFromReadme(md);
  assert.equal(result.commands.length, 0);
  assert.equal(result.section, null);
});

test("strips cd <repo> && prefix but keeps subdirectory cd", () => {
  assert.equal(classifyCommand("cd widget && npm install", "widget").command, "npm install");
  assert.equal(classifyCommand("cd web && npm install", "widget").command, "cd web && npm install");
});

test("classifies dev servers", () => {
  for (const cmd of ["npm run dev", "pnpm dev", "yarn start", "vite", "next dev", "uvicorn app:app", "docker compose up", "cargo run"]) {
    assert.equal(classifyCommand(cmd).kind, "dev", cmd);
  }
  assert.equal(classifyCommand("docker compose up -d").kind, "run");
  assert.equal(classifyCommand("npm test").kind, "run");
});

test("ignores headings inside fenced code blocks", () => {
  const md = [
    "## Getting started",
    "",
    "```bash",
    "# not a heading",
    "npm ci",
    "```",
    "",
    "## License",
    "",
    "MIT",
  ].join("\n");
  const result = extractFromReadme(md);
  assert.equal(result.section, "Getting started");
  assert.deepEqual(result.commands, ["npm ci"]);
});
