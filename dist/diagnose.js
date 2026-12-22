import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnvKeys } from "./detect.js";
import { formatDuration, lastLines } from "./util.js";
const INSTALL_HINT = /\b(npm\s+(ci|install|i)|pnpm\s+(install|i)|yarn(\s+install)?|bun\s+install|pip\s+install|pip3\s+install|uv\s+(sync|pip\s+install)|poetry\s+install|pipenv\s+install|bundle\s+install|composer\s+install|go\s+mod\s+download|cargo\s+(fetch|build)|dotnet\s+restore)\b/;
const ENV_STOPLIST = new Set([
    "ERROR", "WARN", "WARNING", "INFO", "DEBUG", "TRUE", "FALSE", "NULL", "NONE", "NAN", "ENOENT", "EACCES",
    "EPERM", "ETIMEDOUT", "ECONNREFUSED", "ENOTFOUND", "EADDRINUSE", "EBADENGINE", "ERR", "FAIL", "FAILED",
    "SUCCESS", "OK", "GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS", "HTTP", "HTTPS", "JSON", "UTF",
    "API", "URL", "URI", "CLI", "SDK", "ID", "KEY", "TOKEN", "SECRET", "PASSWORD", "HOST", "PORT", "MODE", "ENV",
    "NODE", "PYTHON", "PATH", "HOME", "USER", "SHELL", "TERM", "CI", "TZ", "LANG", "PWD", "TMP", "TEMP",
    "REQUIRED", "MISSING", "UNDEFINED", "SET", "NOT", "VARIABLE", "ENVIRONMENT", "ENV", "VAR",
]);
function readWorkspaceEnvKeys(cwd, hidden) {
    const keys = new Map();
    const candidates = new Set([".env", ".env.local", ".env.development", ".env.test"]);
    for (const h of hidden) {
        if (h.kind === "env" && !h.path.includes("/"))
            candidates.add(h.path);
    }
    for (const file of candidates) {
        const full = join(cwd, file);
        if (!existsSync(full))
            continue;
        try {
            for (const key of parseEnvKeys(readFileSync(full, "utf8"))) {
                if (!keys.has(key))
                    keys.set(key, file);
            }
        }
        catch {
            // ignore
        }
    }
    return keys;
}
function extractEnvCandidates(output) {
    const found = [];
    const patterns = [
        /(?:missing|Missing|MISSING|required|Required|REQUIRED|undefined|Undefined|not set|not defined|must be set|environment variable|Environment variable|env var|env variable)[^\n]{0,80}?\b([A-Z][A-Z0-9_]{2,})\b/g,
        /\b([A-Z][A-Z0-9_]{2,})\b[^\n]{0,50}?(?:is not defined|is undefined|is missing|not found|must be set|is required|was not provided)/g,
        /process\.env\.([A-Z][A-Z0-9_]{2,})/g,
        /KeyError:\s*['"]([A-Z][A-Z0-9_]{2,})['"]/g,
        /os\.environ\[['"]([A-Z][A-Z0-9_]{2,})['"]\]/g,
        /Environment variable\s+['"]?([A-Z][A-Z0-9_]{2,})['"]?/g,
    ];
    for (const pattern of patterns) {
        pattern.lastIndex = 0;
        let m;
        while ((m = pattern.exec(output)) !== null) {
            const name = m[1];
            if (name && name === name.toUpperCase() && !ENV_STOPLIST.has(name) && !found.includes(name))
                found.push(name);
        }
    }
    return found;
}
function mentions(text, name) {
    return new RegExp(`(^|[^A-Za-z0-9_])${name}([^A-Za-z0-9_]|$)`).test(text);
}
function firstLine(text) {
    return text.split("\n")[0]?.trim() ?? "";
}
function cleanOutputLines(output, max = 3) {
    return lastLines(output, 12)
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !/^at\s+/.test(l) && !/^node:internal/.test(l) && !/^Traceback/.test(l))
        .slice(-max);
}
function warmEvidence(warm) {
    if (warm.ran && warm.ok === true && warm.command) {
        return {
            label: "Warm workspace",
            detail: `\`${warm.command}\` passes in your current workspace (${formatDuration(warm.durationMs)}) — something local is hiding this failure.`,
        };
    }
    return null;
}
export function diagnoseFailure(input) {
    const { project, steps, warm, hidden, originalEnv, readmeText, envExampleFile, envExampleKeys, envRefs, timeoutSec } = input;
    const failedIndex = steps.findIndex((s) => s.status === "failed" || s.status === "timed_out");
    if (failedIndex === -1)
        return null;
    const failed = steps[failedIndex];
    if (!failed)
        return null;
    const output = failed.outputTail;
    const lower = output.toLowerCase();
    const cmd = failed.command.split("\n")[0] ?? failed.command;
    const evidence = [];
    const suggestions = [];
    const warmEv = warmEvidence(warm);
    const workspaceEnvKeys = readWorkspaceEnvKeys(input.cwd, hidden);
    const envFileHidden = hidden.find((h) => h.kind === "env");
    const priorSteps = steps.slice(0, failedIndex);
    const installStep = priorSteps.find((s) => s.status === "passed" && INSTALL_HINT.test(s.command));
    if (failed.status === "timed_out") {
        if (warmEv)
            evidence.push(warmEv);
        evidence.push({ label: "Timed out", detail: `\`${cmd}\` was still running after ${timeoutSec}s and was stopped.` });
        return {
            code: "timeout",
            title: "Step timed out",
            summary: `\`${cmd}\` did not finish within ${timeoutSec}s on a fresh clone.`,
            evidence,
            suggestions: [
                "If this is a dev server, remove it from the quickstart or mark it as long-running in freshproof.json.",
                "If it is a slow build or install, raise the limit with `--timeout <seconds>`.",
            ],
        };
    }
    // 1. Missing environment variable
    const envCandidates = extractEnvCandidates(output);
    const knownEnvNames = new Set([
        ...envRefs.map((r) => r.name),
        ...workspaceEnvKeys.keys(),
        ...Object.keys(originalEnv),
    ]);
    const rankedEnv = [...envCandidates].sort((a, b) => Number(knownEnvNames.has(b)) - Number(knownEnvNames.has(a)));
    const envNames = rankedEnv.filter((name) => knownEnvNames.has(name) || /env|missing|required|undefined|not set|not defined|must be set/i.test(output)).slice(0, 3);
    if (envNames.length > 0 && /(env|missing|required|undefined|not set|not defined|must be set|keyerror)/i.test(output)) {
        const names = envNames;
        for (const name of names) {
            const ref = envRefs.find((r) => r.name === name);
            if (ref)
                evidence.push({ label: "Required by code", detail: `${ref.file}:${ref.line} reads \`${name}\`.` });
            const localFile = workspaceEnvKeys.get(name);
            if (localFile) {
                evidence.push({
                    label: "Hidden in your workspace",
                    detail: `\`${localFile}\` defines \`${name}\`, but it is gitignored — a fresh clone never gets it.`,
                });
            }
            else if (originalEnv[name] !== undefined) {
                evidence.push({
                    label: "Hidden in your shell",
                    detail: `\`${name}\` is exported in your shell environment — a new contributor won't have it.`,
                });
            }
            if (envExampleFile) {
                if (!envExampleKeys.includes(name)) {
                    evidence.push({ label: "Undocumented", detail: `\`${envExampleFile}\` does not list \`${name}\`.` });
                }
                else if (!priorSteps.some((s) => /\.env\b/.test(s.command) && /\bcp\b|\bcopy\b/.test(s.command))) {
                    evidence.push({
                        label: "Never copied",
                        detail: `\`${envExampleFile}\` lists \`${name}\`, but the quickstart never copies it to \`.env\`.`,
                    });
                }
            }
            else {
                evidence.push({ label: "No template", detail: "There is no `.env.example` (or similar) in the repository." });
            }
            if (input.readmeFile && !mentions(readmeText, name)) {
                evidence.push({ label: "Not in the README", detail: `The README never mentions \`${name}\`.` });
            }
        }
        if (warmEv)
            evidence.push(warmEv);
        if (envExampleFile) {
            const missingFromExample = names.filter((n) => !envExampleKeys.includes(n));
            if (missingFromExample.length > 0) {
                suggestions.push(`Add ${missingFromExample.map((n) => `\`${n}=\``).join(", ")} to \`${envExampleFile}\` with a placeholder or comment.`);
            }
            if (!priorSteps.some((s) => /\.env\b/.test(s.command) && /\bcp\b|\bcopy\b/.test(s.command))) {
                suggestions.push(`Add \`cp ${envExampleFile} .env\` to the quickstart before \`${cmd}\`.`);
            }
        }
        else {
            suggestions.push(`Commit a \`.env.example\` that lists ${names.map((n) => `\`${n}\``).join(", ")}.`);
        }
        suggestions.push(`Document ${names.map((n) => `\`${n}\``).join(", ")} in the README quickstart.`);
        return {
            code: "missing-env",
            title: names.length === 1 ? `Missing environment variable: ${names[0]}` : `Missing environment variables: ${names.join(", ")}`,
            summary: `\`${cmd}\` needs ${names.map((n) => `\`${n}\``).join(", ")}, but nothing in a fresh clone provides it.`,
            evidence,
            suggestions,
        };
    }
    // 2. Command not found
    const notFoundPatterns = [
        /(?:^|\n)(?:[^\n]*?:\s*)?([\w./-]+): command not found/,
        /(?:^|\n)(?:[^\n]*?:\s*)?([\w./-]+): not found/,
        /(?:^|\n)([^\n]+?) is not recognized as an internal or external command/,
        /spawn ([\w.-]+) ENOENT/,
    ];
    for (const pattern of notFoundPatterns) {
        const m = pattern.exec(output);
        if (m && m[1]) {
            const rawTool = m[1].trim().replace(/^['"]|['"]$/g, "");
            const tool = rawTool.split(/\s+/).pop() ?? rawTool;
            if (tool && tool.length < 60) {
                if (warmEv)
                    evidence.push(warmEv);
                evidence.push({ label: "Not on PATH", detail: `\`${tool}\` is not available in a clean environment.` });
                evidence.push({ label: "Assumed by the quickstart", detail: `\`${cmd}\` calls \`${tool}\` without installing it.` });
                return {
                    code: "missing-tool",
                    title: `\`${tool}\` is not installed`,
                    summary: `The quickstart assumes \`${tool}\` is already on the machine. A fresh clone doesn't install it.`,
                    evidence,
                    suggestions: [
                        `List \`${tool}\` as a prerequisite in the README (how to install it, and the version you expect).`,
                        `Or make it a project-local dependency so \`${cmd}\` works without a global install.`,
                    ],
                };
            }
        }
    }
    // 3. Missing module / dependency
    const modulePatterns = [
        /Cannot find module ['"]([^'"]+)['"]/,
        /Cannot find package ['"]([^'"]+)['"]/,
        /ModuleNotFoundError: No module named ['"]([^'"]+)['"]/,
        /No module named ['"]([^'"]+)['"]/,
        /error: no such module ['"]([^'"]+)['"]/,
    ];
    for (const pattern of modulePatterns) {
        const m = pattern.exec(output);
        if (m && m[1]) {
            const mod = m[1];
            if (warmEv)
                evidence.push(warmEv);
            if (!installStep) {
                evidence.push({ label: "No install step", detail: `No dependency install ran before \`${cmd}\`.` });
                if (project.installCommand) {
                    evidence.push({ label: "Expected", detail: `This repo uses ${project.packageManager ?? "a package manager"}; \`${project.installCommand}\` was never run.` });
                }
                return {
                    code: "missing-install",
                    title: "Dependencies were never installed",
                    summary: `The quickstart jumps straight to \`${cmd}\` without installing dependencies, so a fresh clone has no \`${mod}\`.`,
                    evidence,
                    suggestions: [
                        project.installCommand
                            ? `Add \`${project.installCommand}\` to the quickstart before \`${cmd}\`.`
                            : `Add a dependency install step before \`${cmd}\`.`,
                        "Or record the full step list in freshproof.json.",
                    ],
                };
            }
            if (mod.startsWith(".") || mod.startsWith("/")) {
                evidence.push({ label: "Missing file", detail: `\`${mod}\` is imported but is not in the repository.` });
                return {
                    code: "missing-file",
                    title: `Missing file: ${mod}`,
                    summary: `\`${cmd}\` imports \`${mod}\`, which a fresh clone doesn't have.`,
                    evidence,
                    suggestions: ["Commit the file (check .gitignore), or remove the import."],
                };
            }
            evidence.push({ label: "Still missing after install", detail: `\`${installStep.command}\` ran, but \`${mod}\` is not installed.` });
            return {
                code: "missing-dependency",
                title: `Module not found: ${mod}`,
                summary: `\`${mod}\` is imported by the project but is not installed by \`${installStep.command}\`.`,
                evidence,
                suggestions: [
                    `Add \`${mod}\` to the project's dependencies and commit the updated lockfile.`,
                    "Check that the lockfile is committed and that the install step uses it.",
                ],
            };
        }
    }
    // 4. Missing file (ENOENT)
    const filePatterns = [
        /ENOENT: no such file or directory, open ['"]([^'"]+)['"]/,
        /ENOENT: no such file or directory, stat ['"]([^'"]+)['"]/,
        /FileNotFoundError: \[Errno 2\] No such file or directory: ['"]([^'"]+)['"]/,
        /open ([^\s:]+): no such file or directory/,
        /could not find ['"]([^'"]+\.\w+)['"]/i,
    ];
    for (const pattern of filePatterns) {
        const m = pattern.exec(output);
        if (m && m[1]) {
            const rawPath = m[1].replace(/\\/g, "/");
            const base = rawPath.split("/").pop() ?? rawPath;
            const hiddenMatch = hidden.find((h) => h.path === rawPath || h.path === base || rawPath.endsWith("/" + h.path) || h.path.endsWith("/" + base));
            if (warmEv)
                evidence.push(warmEv);
            if (hiddenMatch) {
                evidence.push({ label: "Gitignored", detail: `\`${hiddenMatch.path}\` exists in your workspace but is ignored by git — a fresh clone doesn't have it.` });
                evidence.push({ label: "Missing in a fresh clone", detail: `\`${cmd}\` failed looking for \`${base}\`.` });
                const example = envExampleFile ?? ".env.example";
                if (/^\.env/.test(base)) {
                    suggestions.push(`Add \`cp ${example} ${base}\` to the quickstart.`);
                    if (!envExampleFile)
                        suggestions.push(`Commit a \`${example}\` so contributors know which variables to fill in.`);
                }
                else {
                    suggestions.push(`Add a quickstart step that creates \`${base}\` (copy it from a committed template).`);
                    suggestions.push(`Or commit a safe default so a fresh clone works out of the box.`);
                }
                return {
                    code: "gitignored-file",
                    title: `\`${base}\` exists on your machine, not in a fresh clone`,
                    summary: `\`${cmd}\` expects \`${base}\`, which is gitignored. The quickstart never creates it.`,
                    evidence,
                    suggestions,
                };
            }
            evidence.push({ label: "Missing file", detail: `\`${cmd}\` looked for \`${rawPath}\`, which is not in the repository.` });
            return {
                code: "missing-file",
                title: `Missing file: ${base}`,
                summary: `\`${cmd}\` expects \`${rawPath}\`, but a fresh clone doesn't contain it.`,
                evidence,
                suggestions: ["Commit the file or add a quickstart step that generates it."],
            };
        }
    }
    // 5. Runtime version mismatch
    if (/unsupported engine|the engine "node" is incompatible|ebadengine|requires node(\.js)?\s*(>=|v?\d)/i.test(output)) {
        if (warmEv)
            evidence.push(warmEv);
        if (project.runtimePin) {
            evidence.push({ label: "Pinned version", detail: `The repo pins \`${project.runtimePin.file}\` → \`${project.runtimePin.value}\`.` });
        }
        else {
            evidence.push({ label: "No version pin", detail: "The repo doesn't pin a runtime version (.nvmrc, engines, .tool-versions)." });
        }
        return {
            code: "engine-mismatch",
            title: "Runtime version mismatch",
            summary: `\`${cmd}\` needs a different runtime version than the one on PATH.`,
            evidence,
            suggestions: [
                "Document the required runtime version in the README and pin it with `.nvmrc` or `engines`.",
                "Use the pinned version in CI (for example `actions/setup-node` with `node-version-file`).",
            ],
        };
    }
    // 6. Missing script
    const scriptMatch = /Missing script:\s*"?([\w:.-]+)"?/.exec(output);
    if (scriptMatch && scriptMatch[1]) {
        if (warmEv)
            evidence.push(warmEv);
        evidence.push({ label: "Not defined", detail: `package.json has no \`${scriptMatch[1]}\` script.` });
        return {
            code: "missing-script",
            title: `No "${scriptMatch[1]}" script in package.json`,
            summary: `The quickstart runs \`${cmd}\`, but package.json doesn't define that script.`,
            evidence,
            suggestions: [`Add the \`${scriptMatch[1]}\` script to package.json, or fix the README command.`],
        };
    }
    // 7. Port in use
    if (/eaddrinuse|address already in use/i.test(output)) {
        if (warmEv)
            evidence.push(warmEv);
        evidence.push({ label: "Port conflict", detail: "The process tried to bind a port that is already taken." });
        return {
            code: "port-in-use",
            title: "Port already in use",
            summary: `\`${cmd}\` tried to bind a port that is already taken on this machine.`,
            evidence,
            suggestions: ["Stop the process using that port, or make the port configurable via an environment variable."],
        };
    }
    // 8. Network
    if (/enotfound|econnrefused|getaddrinfo|could not resolve host|network timeout|etimedout/i.test(output)) {
        if (warmEv)
            evidence.push(warmEv);
        evidence.push({ label: "Network failure", detail: "The step failed while reaching the network." });
        return {
            code: "network",
            title: "Network request failed",
            summary: `\`${cmd}\` failed while reaching the network. The quickstart may depend on a service or on internet access.`,
            evidence,
            suggestions: ["Document any required local services (database, API, Docker) and how to start them."],
        };
    }
    // Fallback
    if (warmEv)
        evidence.push(warmEv);
    const lines = cleanOutputLines(output, 3);
    if (lines.length > 0) {
        evidence.push({ label: "Last output", detail: lines.map((l) => `\`${l}\``).join(" · ") });
    }
    const isTest = failed.kind === "test";
    return {
        code: "step-failed",
        title: isTest ? "Tests fail on a fresh clone" : `\`${cmd}\` failed`,
        summary: isTest
            ? `Setup steps pass, but \`${cmd}\` fails on a fresh clone.`
            : `The quickstart fails at step ${failedIndex + 1} (\`${cmd}\`) on a fresh clone.`,
        evidence,
        suggestions: [
            "Run the failing command in a clean copy of the repo and fix what the quickstart is missing.",
            "Update the README or setup script, then run freshproof again.",
        ],
    };
}
