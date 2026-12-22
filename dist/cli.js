#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { runDoctor } from "./doctor.js";
import { initProject } from "./init.js";
import { renderDoctorTerminal, renderMarkdown, renderTerminal } from "./report.js";
import { FreshproofError, runFreshproof } from "./run.js";
import { readPackageVersion } from "./util.js";
const HELP = `freshproof — prove your project works from a fresh clone

Usage
  freshproof [run] [options]        Warm-check, then verify a fresh clone
  freshproof doctor [options]       Static onboarding audit (no commands executed)
  freshproof init [options]         Write freshproof.json (+ workflow and agent skill)
  freshproof help                   Show this help
  freshproof version                Print the version

Run options
  --step <cmd>          Add a setup command (repeatable; overrides README/config)
  --test <cmd>          Test command to verify the clone (overrides auto-detection)
  --no-test             Do not run a test step
  --timeout <seconds>   Per-step timeout (default 300)
  --warm / --no-warm    Enable/disable the warm workspace baseline (default: on locally, off in CI)
  --no-readme           Do not read commands from README/CONTRIBUTING
  --config <file>       Path to freshproof.json (default ./freshproof.json)
  --env KEY=VALUE       Set an environment variable for the fresh clone (repeatable)
  --inherit KEY         Copy one variable from your environment into the fresh clone (repeatable)
  --shell <path>        Shell used to execute commands (default: bash, then sh)
  --keep                Keep the temporary fresh clone for inspection
  -C, --cwd <dir>       Repository directory (default: current directory)

Output options
  --json                Print the full report as JSON
  --markdown            Print a Markdown report (for PR comments and job summaries)
  --out <file>          Also write the printed report to a file
  --no-color            Disable ANSI colors
  --color               Force ANSI colors

Doctor options
  --json                Print the audit as JSON
  --strict              Exit with code 1 if any check warns or fails
  -C, --cwd <dir>       Repository directory

Init options
  --force               Overwrite existing files
  --workflow            Also write .github/workflows/freshproof.yml
  --skill               Also install the agent skill (.claude/skills and .agents/skills)
  --skill-dir <dir>     Install the agent skill to a custom directory
  -C, --cwd <dir>       Repository directory

Examples
  freshproof
  freshproof --step "npm ci" --test "npm test"
  freshproof --json --out freshproof-report.json
  freshproof doctor --strict
  freshproof init --workflow --skill

Exit codes
  0  fresh clone verified (or doctor/init succeeded)
  1  fresh clone failed (or doctor --strict found warnings)
  2  usage error
`;
const VALUE_FLAGS = new Set([
    "--step", "--test", "--timeout", "--config", "--env", "--inherit", "--shell", "--out", "-C", "--cwd", "--skill-dir",
]);
const BOOLEAN_FLAGS = new Set([
    "--no-test", "--warm", "--no-warm", "--no-readme", "--keep", "--json", "--markdown", "--no-color", "--color",
    "--strict", "--force", "--workflow", "--skill", "--help", "-h", "--version", "-v", "--quiet",
]);
function parseArgs(argv) {
    const parsed = { command: "", positionals: [], values: {}, booleans: new Set(), errors: [] };
    let i = 0;
    while (i < argv.length) {
        const arg = argv[i] ?? "";
        if (arg === "--") {
            parsed.positionals.push(...argv.slice(i + 1));
            break;
        }
        if (arg.startsWith("-") && arg !== "-") {
            const eq = arg.indexOf("=");
            const name = eq === -1 ? arg : arg.slice(0, eq);
            const inline = eq === -1 ? undefined : arg.slice(eq + 1);
            if (VALUE_FLAGS.has(name)) {
                const value = inline ?? argv[i + 1];
                if (value === undefined) {
                    parsed.errors.push(`Missing value for ${name}`);
                }
                else {
                    (parsed.values[name] ??= []).push(value);
                    if (inline === undefined)
                        i++;
                }
            }
            else if (BOOLEAN_FLAGS.has(name)) {
                parsed.booleans.add(name);
            }
            else {
                parsed.errors.push(`Unknown option: ${name}`);
            }
            i++;
            continue;
        }
        if (!parsed.command && ["run", "doctor", "init", "help", "version"].includes(arg)) {
            parsed.command = arg;
        }
        else {
            parsed.positionals.push(arg);
        }
        i++;
    }
    if (!parsed.command)
        parsed.command = "run";
    return parsed;
}
function parseKeyValues(items, flag, errors) {
    const out = {};
    for (const item of items ?? []) {
        const eq = item.indexOf("=");
        if (eq <= 0) {
            errors.push(`${flag} expects KEY=VALUE, got: ${item}`);
            continue;
        }
        out[item.slice(0, eq)] = item.slice(eq + 1);
    }
    return out;
}
function lastValue(parsed, name) {
    const values = parsed.values[name];
    return values && values.length > 0 ? values[values.length - 1] : undefined;
}
function writeOut(path, content) {
    if (!path)
        return;
    writeFileSync(resolve(path), content + (content.endsWith("\n") ? "" : "\n"), "utf8");
}
async function main() {
    const parsed = parseArgs(process.argv.slice(2));
    if (parsed.errors.length > 0) {
        for (const e of parsed.errors)
            console.error(`freshproof: ${e}`);
        console.error("Run `freshproof help` for usage.");
        return 2;
    }
    if (parsed.booleans.has("--help") || parsed.booleans.has("-h") || parsed.command === "help") {
        console.log(HELP);
        return 0;
    }
    if (parsed.booleans.has("--version") || parsed.booleans.has("-v") || parsed.command === "version") {
        console.log(readPackageVersion());
        return 0;
    }
    const cwd = resolve(lastValue(parsed, "-C") ?? lastValue(parsed, "--cwd") ?? parsed.positionals[0] ?? process.cwd());
    const json = parsed.booleans.has("--json");
    const markdown = parsed.booleans.has("--markdown");
    const out = lastValue(parsed, "--out");
    const color = parsed.booleans.has("--no-color") ? false : parsed.booleans.has("--color") ? true : Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
    if (parsed.command === "doctor") {
        const report = await runDoctor(cwd);
        const text = json ? JSON.stringify(report, null, 2) : renderDoctorTerminal(report, color);
        console.log(text);
        writeOut(out, text);
        if (parsed.booleans.has("--strict") && report.score < report.maxScore)
            return 1;
        return 0;
    }
    if (parsed.command === "init") {
        const result = await initProject({
            cwd,
            force: parsed.booleans.has("--force"),
            workflow: parsed.booleans.has("--workflow"),
            skill: parsed.booleans.has("--skill"),
            skillDir: lastValue(parsed, "--skill-dir"),
        });
        console.log(`freshproof init · ${result.root}`);
        for (const file of result.written)
            console.log(`  ✓ wrote ${file}`);
        for (const file of result.skipped)
            console.log(`  – skipped ${file}`);
        for (const note of result.notes)
            console.log(`  Note: ${note}`);
        console.log("");
        console.log("Next: run `freshproof` to verify a fresh clone.");
        return 0;
    }
    const timeoutRaw = lastValue(parsed, "--timeout");
    let timeoutSec;
    if (timeoutRaw !== undefined) {
        timeoutSec = Number(timeoutRaw);
        if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
            console.error("freshproof: --timeout expects a positive number of seconds");
            return 2;
        }
    }
    const envErrors = [];
    const env = parseKeyValues(parsed.values["--env"], "--env", envErrors);
    if (envErrors.length > 0) {
        for (const e of envErrors)
            console.error(`freshproof: ${e}`);
        return 2;
    }
    const options = {
        cwd,
        steps: parsed.values["--step"],
        test: lastValue(parsed, "--test"),
        timeoutSec,
        keep: parsed.booleans.has("--keep"),
        warm: parsed.booleans.has("--warm") ? true : parsed.booleans.has("--no-warm") ? false : undefined,
        shell: lastValue(parsed, "--shell"),
        configPath: lastValue(parsed, "--config"),
        noReadme: parsed.booleans.has("--no-readme"),
        noTest: parsed.booleans.has("--no-test"),
        env,
        inheritEnv: parsed.values["--inherit"],
        color,
        quiet: parsed.booleans.has("--quiet"),
    };
    const report = await runFreshproof(options);
    if (json) {
        const text = JSON.stringify(report, null, 2);
        if (!options.quiet)
            console.log(text);
        writeOut(out, text);
    }
    else if (markdown) {
        const text = renderMarkdown(report);
        if (!options.quiet)
            console.log(text);
        writeOut(out, text);
    }
    else {
        const text = renderTerminal(report, color);
        if (!options.quiet)
            console.log(text);
        writeOut(out, color ? renderTerminal(report, false) : text);
    }
    return report.cold.ok ? 0 : 1;
}
main()
    .then((code) => {
    process.exitCode = code;
})
    .catch((error) => {
    if (error instanceof FreshproofError) {
        console.error(`freshproof: ${error.message}`);
        process.exitCode = 1;
        return;
    }
    console.error(`freshproof: unexpected error: ${error.stack ?? error}`);
    process.exitCode = 1;
});
