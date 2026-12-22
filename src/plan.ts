import type { ProjectInfo } from "./detect.ts";
import type { ReadmeExtraction } from "./readme.ts";
import type { FreshproofConfig, Plan, PlanStep, RunOptions } from "./types.ts";

export interface BuildPlanInput {
  project: ProjectInfo;
  config: FreshproofConfig | null;
  options: RunOptions;
  readme: ReadmeExtraction;
}

const INSTALL_HINT =
  /\b(npm\s+(ci|install|i)|pnpm\s+(install|i)|yarn(\s+install)?|bun\s+install|pip\s+install|pip3\s+install|uv\s+(sync|pip\s+install)|poetry\s+install|pipenv\s+install|bundle\s+install|composer\s+install|go\s+mod\s+download|cargo\s+(fetch|build)|dotnet\s+restore|mvn\s+.*(dependency|install)|gradle\s+build)\b/;

export function resolveTestCommand(input: BuildPlanInput): string | null {
  const { options, config, project } = input;
  if (options.noTest) return null;
  if (options.test !== undefined) return options.test && options.test.trim().length > 0 ? options.test.trim() : null;
  if (config && config.test !== undefined) return config.test && config.test.trim().length > 0 ? config.test.trim() : null;
  return project.testCommand;
}

export function buildPlan(input: BuildPlanInput): Plan {
  const { project, config, options, readme } = input;
  const notes: string[] = [];
  const testCommand = resolveTestCommand(input);
  let source: Plan["source"];
  let sourceLabel: string;
  const steps: PlanStep[] = [];

  const pushSetup = (command: string, origin: PlanStep["origin"], cwd?: string) => {
    const trimmed = command.trim();
    if (!trimmed) return;
    steps.push({ command: trimmed, kind: "setup", origin, cwd });
  };

  if (options.steps && options.steps.length > 0) {
    source = "flags";
    sourceLabel = "--step flags";
    for (const step of options.steps) pushSetup(step, "flags");
  } else if (config?.steps && config.steps.length > 0) {
    source = "config";
    sourceLabel = "freshproof.json";
    for (const step of config.steps) {
      if (typeof step === "string") pushSetup(step, "config");
      else if (step && typeof step.run === "string") pushSetup(step.run, "config", step.cwd);
    }
  } else if (!options.noReadme && readme.commands.length > 0) {
    source = "readme";
    sourceLabel = `${readme.file ?? "README"} › "${readme.section ?? "quickstart"}"`;
    for (const command of readme.commands) pushSetup(command, "readme");
    if (readme.skipped.length > 0) {
      notes.push(
        `Skipped ${readme.skipped.length} README command${readme.skipped.length === 1 ? "" : "s"} that cannot run in a fresh clone (${readme.skipped
          .map((s) => `\`${s.command.split("\n")[0]}\``)
          .slice(0, 3)
          .join(", ")}${readme.skipped.length > 3 ? ", …" : ""}).`
      );
    }
    if (project.installCommand && !steps.some((s) => INSTALL_HINT.test(s.command))) {
      notes.push(
        `The README quickstart never installs dependencies (expected something like \`${project.installCommand}\`). A fresh clone has no node_modules or virtualenv.`
      );
    }
  } else {
    source = "auto";
    sourceLabel = "auto-detected";
    if (project.installCommand) pushSetup(project.installCommand, "auto");
    if (readme.file && readme.commands.length === 0) {
      notes.push(`No runnable quickstart commands found in ${readme.file}; falling back to auto-detected steps.`);
    } else if (!readme.file) {
      notes.push("No README found; falling back to auto-detected steps.");
    }
  }

  if (testCommand) {
    const alreadyLast = steps.length > 0 && steps[steps.length - 1]?.command === testCommand;
    if (!alreadyLast) {
      steps.push({ command: testCommand, kind: "test", origin: source });
    } else {
      const last = steps[steps.length - 1];
      if (last) last.kind = "test";
    }
  } else if (!options.noTest) {
    notes.push("No test command detected. freshproof will verify the setup steps only — set one with `--test` or in freshproof.json.");
  }

  for (const dev of readme.devCommands) {
    if (source === "readme" && !steps.some((s) => s.command === dev)) {
      steps.push({ command: dev, kind: "dev", origin: "readme", skipReason: "long-running dev server" });
    }
  }

  if (steps.length === 0) {
    notes.push("Nothing to run. Add steps to freshproof.json, pass --step, or document a quickstart in your README.");
  }

  return { source, sourceLabel, steps, testCommand, notes };
}
