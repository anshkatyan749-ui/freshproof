import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { detectProject, findReadmeText } from "./detect.ts";
import { readReadme } from "./readme.ts";
import type { FreshproofConfig } from "./types.ts";
import { gitInfo } from "./workspace.ts";

export const WORKFLOW_TEMPLATE = `name: freshproof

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

      # If your project needs a specific runtime, set it up before freshproof:
      # - uses: actions/setup-node@v4
      #   with:
      #     node-version-file: .nvmrc

      - uses: anshkatyan749-ui/freshproof@v1
        with:
          # steps: "npm ci"        # optional: override the commands read from README
          # test: "npm test"       # optional: override the auto-detected test command
          timeout: "300"           # seconds allowed per step
`;

export interface InitOptions {
  cwd: string;
  force?: boolean;
  workflow?: boolean;
  skill?: boolean;
  skillDir?: string;
}

export interface InitResult {
  root: string;
  written: string[];
  skipped: string[];
  config: FreshproofConfig | null;
  notes: string[];
}

function skillSource(): string | null {
  const candidates = [
    new URL("../skills/freshproof/SKILL.md", import.meta.url),
    new URL("../../skills/freshproof/SKILL.md", import.meta.url),
  ];
  for (const candidate of candidates) {
    try {
      return readFileSync(candidate, "utf8");
    } catch {
      // try next
    }
  }
  return null;
}

export async function initProject(options: InitOptions): Promise<InitResult> {
  const info = await gitInfo(resolve(options.cwd));
  const root = info.root;
  const project = detectProject(root);
  const readme = readReadme(root, info.name);
  const notes: string[] = [];
  const written: string[] = [];
  const skipped: string[] = [];

  const config: FreshproofConfig = {};
  if (readme.commands.length > 0) {
    config.steps = readme.commands;
    notes.push(`Steps copied from ${readme.file} › "${readme.section}" — edit them to taste.`);
  } else if (project.installCommand || project.testCommand) {
    config.steps = [project.installCommand, project.testCommand].filter((s): s is string => Boolean(s));
    notes.push("No README quickstart found — steps were auto-detected.");
  } else {
    config.steps = [];
    notes.push("Could not detect any steps. Add your setup commands to freshproof.json.");
  }
  if (project.testCommand) config.test = project.testCommand;
  config.timeoutSec = 300;

  const configPath = join(root, "freshproof.json");
  if (existsSync(configPath) && !options.force) {
    skipped.push("freshproof.json (already exists; use --force to overwrite)");
  } else {
    writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
    written.push("freshproof.json");
  }

  if (options.workflow) {
    const workflowPath = join(root, ".github", "workflows", "freshproof.yml");
    if (existsSync(workflowPath) && !options.force) {
      skipped.push(".github/workflows/freshproof.yml (already exists; use --force to overwrite)");
    } else {
      mkdirSync(dirname(workflowPath), { recursive: true });
      writeFileSync(workflowPath, WORKFLOW_TEMPLATE, "utf8");
      written.push(".github/workflows/freshproof.yml");
    }
  }

  if (options.skill) {
    const source = skillSource();
    if (!source) {
      notes.push("Could not find the bundled skill file. Copy skills/freshproof/SKILL.md from the freshproof repository.");
    } else {
      const targets = options.skillDir
        ? [options.skillDir]
        : [".claude/skills/freshproof", ".agents/skills/freshproof"];
      for (const target of targets) {
        const dir = resolve(root, target);
        const skillPath = join(dir, "SKILL.md");
        if (existsSync(skillPath) && !options.force) {
          skipped.push(`${target}/SKILL.md (already exists; use --force to overwrite)`);
          continue;
        }
        mkdirSync(dir, { recursive: true });
        writeFileSync(skillPath, source, "utf8");
        written.push(`${target}/SKILL.md`);
      }
    }
  }

  return { root, written, skipped, config, notes };
}

export function hasReadmeQuickstart(cwd: string): boolean {
  return /```/.test(findReadmeText(cwd));
}
