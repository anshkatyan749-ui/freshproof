import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { exec } from "../src/util.ts";

export function makeTempDir(prefix = "freshproof-test-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function writeFiles(root: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
  }
}

export function removeDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

export async function makeGitRepo(dir: string): Promise<NodeJS.ProcessEnv> {
  const configPath = join(dir, "..", `gitconfig-${Math.random().toString(36).slice(2)}`);
  writeFileSync(
    configPath,
    "[user]\n\tname = Freshproof Test\n\temail = test@freshproof.dev\n[init]\n\tdefaultBranch = main\n",
    "utf8"
  );
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: configPath, GIT_CONFIG_NOSYSTEM: "1" };
  await exec("git", ["init", "-q"], { cwd: dir, env });
  await exec("git", ["add", "-A"], { cwd: dir, env });
  await exec("git", ["commit", "-qm", "initial"], { cwd: dir, env });
  return env;
}

export const NODE = process.execPath;
