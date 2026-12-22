import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { detectProject, findEnvExample, findEnvReferences, findReadmeText, parseEnvKeys } from "./detect.js";
import { diagnoseFailure } from "./diagnose.js";
import { buildPlan } from "./plan.js";
import { readReadme } from "./readme.js";
import { renderMarkdown, renderTerminal } from "./report.js";
import { failedStepIndex, runCommand, runPlan } from "./runner.js";
import { formatDuration, readPackageVersion, tail } from "./util.js";
import { buildCleanEnv, createFreshCopy, detectShell, findHiddenFiles, gitInfo, listFilesToCopy, } from "./workspace.js";
export class FreshproofError extends Error {
}
export function loadConfig(root, configPath) {
    const path = configPath ? resolve(root, configPath) : join(root, "freshproof.json");
    if (!existsSync(path)) {
        if (configPath)
            throw new FreshproofError(`Config file not found: ${configPath}`);
        return { config: null, path: null };
    }
    let raw;
    try {
        raw = readFileSync(path, "utf8");
    }
    catch (error) {
        throw new FreshproofError(`Could not read config ${path}: ${error.message}`);
    }
    let parsed;
    try {
        parsed = JSON.parse(raw);
    }
    catch (error) {
        throw new FreshproofError(`Invalid JSON in ${path}: ${error.message}`);
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new FreshproofError(`Config in ${path} must be a JSON object.`);
    }
    const config = parsed;
    if (config.steps !== undefined && !Array.isArray(config.steps)) {
        throw new FreshproofError(`"steps" in ${path} must be an array.`);
    }
    if (config.timeoutSec !== undefined && (typeof config.timeoutSec !== "number" || config.timeoutSec <= 0)) {
        throw new FreshproofError(`"timeoutSec" in ${path} must be a positive number.`);
    }
    return { config, path };
}
export async function runFreshproof(options) {
    const startedAt = new Date().toISOString();
    const started = Date.now();
    const cwd = resolve(options.cwd);
    if (!existsSync(cwd))
        throw new FreshproofError(`Directory not found: ${cwd}`);
    const info = await gitInfo(cwd);
    const root = info.root;
    const { config } = loadConfig(root, options.configPath);
    const project = detectProject(root);
    const readme = options.noReadme
        ? { file: null, section: null, commands: [], devCommands: [], skipped: [] }
        : readReadme(root, info.name);
    const plan = buildPlan({ project, config, options, readme });
    const timeoutSec = options.timeoutSec ?? config?.timeoutSec ?? 300;
    const timeoutMs = timeoutSec * 1000;
    const shell = detectShell(options.shell);
    const shouldWarm = options.warm ?? config?.warm ?? !process.env.CI;
    let warm;
    if (shouldWarm && plan.testCommand) {
        const outcome = await runCommand({
            command: plan.testCommand,
            cwd: root,
            env: process.env,
            shell,
            timeoutMs,
        });
        warm = {
            ran: true,
            command: plan.testCommand,
            ok: outcome.status === "passed",
            exitCode: outcome.exitCode,
            durationMs: outcome.durationMs,
            outputTail: tail(outcome.output, 4000),
        };
    }
    else {
        warm = {
            ran: false,
            command: plan.testCommand,
            ok: null,
            exitCode: null,
            durationMs: 0,
            outputTail: "",
            reason: !plan.testCommand ? "no test command" : process.env.CI ? "CI environment" : "disabled",
        };
    }
    const files = await listFilesToCopy(info);
    const hidden = await findHiddenFiles(info, files);
    const fresh = await createFreshCopy(root, files);
    const freshDir = fresh.dir;
    const baseTmp = dirname(freshDir);
    const tempHome = join(baseTmp, "home");
    const tempTmp = join(baseTmp, "tmp");
    mkdirSync(tempHome, { recursive: true });
    mkdirSync(tempTmp, { recursive: true });
    const cleanEnv = buildCleanEnv({
        originalEnv: process.env,
        home: tempHome,
        tmp: tempTmp,
        extra: { ...(config?.env ?? {}), ...(options.env ?? {}) },
        inherit: [...(config?.inheritEnv ?? []), ...(options.inheritEnv ?? [])],
    });
    let steps;
    try {
        steps = await runPlan({ steps: plan.steps, cwd: freshDir, env: cleanEnv, shell, timeoutMs });
    }
    catch (error) {
        rmSync(baseTmp, { recursive: true, force: true });
        throw error;
    }
    const failedIndex = failedStepIndex(steps);
    const anyPassed = steps.some((s) => s.status === "passed");
    const coldOk = steps.length > 0 && failedIndex === null && anyPassed;
    const coldDuration = steps.reduce((sum, s) => sum + s.durationMs, 0);
    const envExampleFile = findEnvExample(root);
    const envExampleKeys = envExampleFile ? parseEnvKeys(readFileSync(join(root, envExampleFile), "utf8")) : [];
    const envRefs = findEnvReferences(root);
    const readmeText = findReadmeText(root);
    const diagnosis = coldOk
        ? null
        : diagnoseFailure({
            cwd: root,
            project,
            plan,
            steps,
            warm,
            hidden,
            originalEnv: process.env,
            readmeFile: readme.file,
            readmeText,
            envExampleFile,
            envExampleKeys,
            envRefs,
            timeoutSec,
        });
    let verdict;
    let headline;
    if (coldOk) {
        const testRan = steps.some((s) => s.kind === "test" && s.status === "passed");
        if (testRan) {
            verdict = "verified";
            headline = `Onboarding verified — a new contributor is green in ${formatDuration(coldDuration)}.`;
        }
        else {
            verdict = "setup-only";
            headline = `Setup steps pass from a fresh clone in ${formatDuration(coldDuration)}.`;
        }
    }
    else if (steps.length === 0) {
        verdict = "broken";
        headline = "Nothing ran — add steps to freshproof.json, pass --step, or document a quickstart in your README.";
    }
    else if (warm.ran && warm.ok === true) {
        verdict = "works-on-my-machine";
        headline = "Works on your machine. Breaks on a fresh clone.";
    }
    else {
        verdict = "broken";
        const failed = failedIndex !== null ? steps[failedIndex] : null;
        headline = failed
            ? `A new contributor gets stuck at step ${(failedIndex ?? 0) + 1}: \`${failed.command.split("\n")[0]}\`.`
            : "freshproof could not verify this repo.";
    }
    const keep = options.keep === true;
    const keptDir = keep ? freshDir : null;
    if (!keep) {
        rmSync(baseTmp, { recursive: true, force: true });
    }
    return {
        schemaVersion: 1,
        tool: { name: "freshproof", version: readPackageVersion() },
        repo: {
            name: info.name,
            root,
            commit: info.commit,
            dirty: info.dirty,
            isGit: info.isGit,
        },
        startedAt,
        durationMs: Date.now() - started,
        plan,
        warm,
        cold: {
            ok: coldOk,
            dir: keptDir,
            kept: keep,
            durationMs: coldDuration,
            steps,
            failedStepIndex: failedIndex,
            filesCopied: fresh.copied,
        },
        hidden,
        diagnosis,
        verdict,
        headline,
    };
}
export { renderMarkdown, renderTerminal };
