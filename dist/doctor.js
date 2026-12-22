import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { detectProject, findEnvExample, findEnvReferences, findReadmeText, hasCiWorkflow, parseEnvKeys, readJson, } from "./detect.js";
import { readReadme } from "./readme.js";
import { readFileSync } from "node:fs";
import { gitInfo, findHiddenFiles, listFilesToCopy } from "./workspace.js";
const INSTALL_HINT = /\b(npm\s+(ci|install|i)|pnpm\s+(install|i)|yarn(\s+install)?|bun\s+install|pip\s+install|pip3\s+install|uv\s+(sync|pip\s+install)|poetry\s+install|pipenv\s+install|bundle\s+install|composer\s+install|go\s+mod\s+download|cargo\s+(fetch|build)|dotnet\s+restore|mvn\s+.*(dependency|install)|gradle\s+build)\b/;
export async function runDoctor(cwdInput) {
    const cwd = resolve(cwdInput);
    const info = await gitInfo(cwd);
    const root = info.root;
    const project = detectProject(root);
    const readme = readReadme(root, info.name);
    const readmeText = findReadmeText(root);
    const envRefs = findEnvReferences(root);
    const envExampleFile = findEnvExample(root);
    const envExampleKeys = envExampleFile ? parseEnvKeys(readFileSync(join(root, envExampleFile), "utf8")) : [];
    const config = readJson(join(root, "freshproof.json"));
    const checks = [];
    const add = (check, scored = true) => checks.push({ ...check, scored });
    // 1. README
    if (readme.file) {
        add({ id: "readme", title: "README", status: "pass", detail: `${readme.file} found` });
    }
    else {
        add({ id: "readme", title: "README", status: "fail", detail: "No README found", hint: "Add a README with a Getting started section." });
    }
    // 2. Quickstart commands
    const configSteps = config?.steps?.length ?? 0;
    if (readme.commands.length > 0) {
        add({
            id: "quickstart",
            title: "Quickstart",
            status: "pass",
            detail: `${readme.commands.length} runnable command${readme.commands.length === 1 ? "" : "s"} in ${readme.file} › "${readme.section}"`,
        });
    }
    else if (configSteps > 0) {
        add({ id: "quickstart", title: "Quickstart", status: "pass", detail: `${configSteps} step${configSteps === 1 ? "" : "s"} in freshproof.json` });
    }
    else {
        add({
            id: "quickstart",
            title: "Quickstart",
            status: "warn",
            detail: "No runnable quickstart commands found",
            hint: "Add a \"Getting started\" section with shell commands, or tag a block with ```sh freshproof.",
        });
    }
    // 3. Install step
    const allCommands = [...readme.commands, ...(config?.steps ?? []).map((s) => (typeof s === "string" ? s : s.run))];
    if (project.installCommand) {
        if (allCommands.some((c) => INSTALL_HINT.test(c))) {
            add({ id: "install-step", title: "Install step", status: "pass", detail: `Quickstart installs dependencies (${project.installCommand})` });
        }
        else {
            add({
                id: "install-step",
                title: "Install step",
                status: "warn",
                detail: `Quickstart never installs dependencies (expected \`${project.installCommand}\`)`,
                hint: "A fresh clone has no node_modules or virtualenv.",
            });
        }
    }
    else {
        add({ id: "install-step", title: "Install step", status: "info", detail: "No dependency manifest detected" }, false);
    }
    // 4. Test command
    const testCommand = config?.test ?? project.testCommand;
    if (testCommand) {
        add({ id: "test-command", title: "Test command", status: "pass", detail: `\`${testCommand}\`` });
    }
    else {
        add({
            id: "test-command",
            title: "Test command",
            status: "warn",
            detail: "No test command detected",
            hint: "Add a test script so freshproof can verify the project actually runs.",
        });
    }
    // 5. Lockfile
    if (project.kind === "node" || project.kind === "python" || project.kind === "ruby" || project.kind === "php" || project.kind === "rust" || project.kind === "go") {
        if (project.lockfile) {
            add({ id: "lockfile", title: "Lockfile", status: "pass", detail: `${project.lockfile} committed` });
        }
        else {
            add({
                id: "lockfile",
                title: "Lockfile",
                status: "warn",
                detail: "No lockfile committed",
                hint: "Commit your lockfile so every contributor installs the same dependency versions.",
            });
        }
    }
    else {
        add({ id: "lockfile", title: "Lockfile", status: "info", detail: "Not applicable" }, false);
    }
    // 6. Runtime pin
    if (project.runtimePin) {
        add({ id: "runtime-pin", title: "Runtime pin", status: "pass", detail: `${project.runtimePin.file} → ${project.runtimePin.value}` });
    }
    else {
        add({
            id: "runtime-pin",
            title: "Runtime pin",
            status: "warn",
            detail: "Runtime version is not pinned",
            hint: "Add .nvmrc or package.json#engines so contributors use the right version.",
        });
    }
    // 7. Env template
    const uniqueRefs = [...new Set(envRefs.map((r) => r.name))];
    if (uniqueRefs.length === 0) {
        add({ id: "env-example", title: "Env template", status: "info", detail: "No environment variables referenced in code" }, false);
    }
    else if (!envExampleFile) {
        add({
            id: "env-example",
            title: "Env template",
            status: "warn",
            detail: `${uniqueRefs.length} env var${uniqueRefs.length === 1 ? "" : "s"} used in code, but no .env.example exists: ${uniqueRefs.slice(0, 6).join(", ")}${uniqueRefs.length > 6 ? ", …" : ""}`,
            hint: `Commit a .env.example listing: ${uniqueRefs.slice(0, 6).join(", ")}${uniqueRefs.length > 6 ? ", …" : ""}`,
        });
    }
    else {
        const missing = uniqueRefs.filter((n) => !envExampleKeys.includes(n));
        if (missing.length === 0) {
            add({ id: "env-example", title: "Env template", status: "pass", detail: `${envExampleFile} covers all ${uniqueRefs.length} env var${uniqueRefs.length === 1 ? "" : "s"} used in code` });
        }
        else {
            add({
                id: "env-example",
                title: "Env template",
                status: "warn",
                detail: `${missing.length} env var${missing.length === 1 ? "" : "s"} used in code missing from ${envExampleFile}: ${missing.slice(0, 6).join(", ")}${missing.length > 6 ? ", …" : ""}`,
                hint: "Add them with placeholder values so new contributors know what to fill in.",
            });
        }
    }
    // 8. Env documented in README
    if (uniqueRefs.length > 0) {
        const undocumented = uniqueRefs.filter((n) => !new RegExp(`(^|[^A-Za-z0-9_])${n}([^A-Za-z0-9_]|$)`).test(readmeText));
        if (undocumented.length === 0) {
            add({ id: "env-docs", title: "Env docs", status: "pass", detail: `All ${uniqueRefs.length} env var${uniqueRefs.length === 1 ? "" : "s"} mentioned in the README` });
        }
        else {
            add({
                id: "env-docs",
                title: "Env docs",
                status: "warn",
                detail: `${undocumented.length} env var${undocumented.length === 1 ? "" : "s"} not mentioned in the README: ${undocumented.slice(0, 6).join(", ")}${undocumented.length > 6 ? ", …" : ""}`,
                hint: "Document required variables in the quickstart or link to .env.example.",
            });
        }
    }
    // 9. CI
    if (hasCiWorkflow(root)) {
        add({ id: "ci", title: "CI workflow", status: "pass", detail: "GitHub Actions workflow found" });
    }
    else {
        add({
            id: "ci",
            title: "CI workflow",
            status: "warn",
            detail: "No GitHub Actions workflow found",
            hint: "Add a workflow that runs tests on pull requests.",
        });
    }
    // 10. Local-only files (info)
    const files = await listFilesToCopy(info);
    const hidden = await findHiddenFiles(info, files);
    const localOnly = hidden.filter((h) => h.kind === "env" || h.kind === "secret" || h.kind === "local");
    if (localOnly.length > 0) {
        add({
            id: "local-files",
            title: "Local-only files",
            status: "info",
            detail: `${localOnly.map((h) => `\`${h.path}\``).join(", ")} exist${localOnly.length === 1 ? "s" : ""} in your workspace but ${localOnly.length === 1 ? "is" : "are"} gitignored`,
            hint: "Make sure the quickstart explains how a new contributor creates them.",
        }, false);
    }
    // 11. CONTRIBUTING (info)
    if (existsSync(join(root, "CONTRIBUTING.md")) || existsSync(join(root, ".github", "CONTRIBUTING.md"))) {
        add({ id: "contributing", title: "CONTRIBUTING", status: "pass", detail: "CONTRIBUTING.md found" }, false);
    }
    const scored = checks.filter((c) => c.scored);
    const score = scored.filter((c) => c.status === "pass").length;
    return {
        schemaVersion: 1,
        repo: info.name,
        score,
        maxScore: scored.length,
        checks: checks.map(({ scored: _scored, ...rest }) => rest),
    };
}
