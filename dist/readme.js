import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
const README_CANDIDATES = [
    "README.md",
    "readme.md",
    "Readme.md",
    "README.MD",
    "README.markdown",
    "README",
    "CONTRIBUTING.md",
    "contributing.md",
    "docs/CONTRIBUTING.md",
    ".github/CONTRIBUTING.md",
];
const SETUP_HEADING = /\b(quick\s?start|getting started|get started|setup|set up|install(?:ation|ing)?|local (?:dev|development)|development|running (?:locally|it|the (?:project|app|application|server))|run (?:it|locally|the (?:project|app|application|server))|from source|try it|first run|build from source|how to (?:run|start|build|install))\b/i;
const STRONG_HEADING = /\b(quick\s?start|getting started|get started|setup|set up|local (?:dev|development)|development|from source|first run)\b/i;
const SHELL_LANGS = new Set([
    "bash",
    "sh",
    "shell",
    "zsh",
    "console",
    "shellsession",
    "terminal",
    "fish",
    "powershell",
    "ps",
    "pwsh",
    "cmd",
    "bat",
    "batch",
    "",
]);
const PROMPT_LANGS = new Set(["console", "shellsession", "terminal"]);
const KNOWN_COMMANDS = new Set([
    "npm", "npx", "yarn", "pnpm", "bun", "bunx", "node", "deno", "git", "cd", "cp", "mv", "mkdir", "touch",
    "echo", "export", "set", "source", ".", "pip", "pip3", "python", "python3", "uv", "poetry", "pipenv",
    "go", "cargo", "rustup", "make", "docker", "docker-compose", "bundle", "gem", "composer", "php", "dotnet",
    "mvn", "gradle", "gradlew", "curl", "wget", "brew", "apt", "apt-get", "chmod", "corepack", "volta", "fnm",
    "nvm", "asdf", "mise", "direnv", "createdb", "psql", "mysql", "redis-server", "mongod", "sqlite3", "cat",
    "rm", "ln", "tar", "unzip", "sh", "bash", "zsh", "env", "nvm", "nodenv", "rbenv", "pyenv", "virtualenv",
    "conda", "mamba", "just", "task", "turbo", "nx", "rails", "rake", "flask", "uvicorn", "gunicorn", "hugo",
    "jekyll", "vite", "next", "nuxt", "astro", "ng", "expo", "tsc", "eslint", "prettier", "vitest", "jest",
    "pytest", "tox", "nox", "hatch", "pdm", "rye", "zig", "cmake", "ninja", "meson", "bazel", "buck2",
]);
const DEV_PATTERNS = [
    /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(dev|start|serve|watch)\b/,
    /\b(npm|pnpm|yarn|bun)\s+run\s+[\w:-]*(dev|watch|serve)[\w:-]*\b/,
    /\b(vite|next dev|nuxt dev|astro dev|ng serve|expo start|react-native start|webpack serve|remix vite:dev)\b/,
    /\b(rails|rake)\s+(s|server)\b/,
    /\bmanage\.py\s+runserver\b/,
    /\b(uvicorn|gunicorn|flask run|hypercorn)\b/,
    /\bcargo\s+(run|watch)\b/,
    /\bgo\s+run\b/,
    /\bdocker[ -]compose\s+up\b(?!.*\s-d\b)/,
    /\bdocker\s+run\b(?!.*\s-d\b)/,
    /\bmake\s+(dev|serve|start|run)\b/,
    /\bpython3?\s+-m\s+http\.server\b/,
    /\bphp\s+-S\b/,
    /\b(hugo|jekyll)\s+(serve|server)\b/,
    /\b(tsc|vite|webpack|rollup|esbuild)\s+(-w|--watch)\b/,
];
const PLACEHOLDER_PATTERNS = [
    /<[A-Za-z][^>]*>/,
    /\bYOUR_[A-Z0-9_]+\b/,
    /\byour-[a-z0-9-]+\b/i,
    /\bxxx+\b/i,
    /(^|\s)\.\.\.(\s|$)/,
    /\{\{[^}]+\}\}/,
    /\b(sk_live_|sk_test_|ghp_|AKIA)[A-Za-z0-9]*\.\.\./,
    /\/path\/to\//,
    /\/Users\/[^/\s]+\//,
    /\/home\/[^/\s]+\//,
    /\byour[-_](repo|project|app|token|key|api|domain|bucket)\b/i,
];
export function findReadmeFile(cwd) {
    for (const candidate of README_CANDIDATES) {
        if (existsSync(join(cwd, candidate)))
            return candidate;
    }
    return null;
}
function parseSections(markdown) {
    const lines = markdown.replace(/\r\n/g, "\n").split("\n");
    const headings = [];
    let fenceChar = null;
    let fenceLen = 0;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? "";
        const fence = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
        if (fence) {
            const marker = fence[1] ?? "";
            if (fenceChar === null) {
                fenceChar = marker[0] ?? "`";
                fenceLen = marker.length;
            }
            else if (marker[0] === fenceChar && marker.length >= fenceLen) {
                fenceChar = null;
                fenceLen = 0;
            }
            continue;
        }
        if (fenceChar !== null)
            continue;
        const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
        if (heading) {
            headings.push({ level: (heading[1] ?? "#").length, text: (heading[2] ?? "").trim(), line: i });
        }
    }
    return headings.map((h, index) => {
        let endLine = lines.length;
        for (let j = index + 1; j < headings.length; j++) {
            const next = headings[j];
            if (next && next.level <= h.level) {
                endLine = next.line;
                break;
            }
        }
        return { level: h.level, heading: h.text, startLine: h.line, endLine };
    });
}
function extractBlocks(markdown, startLine, endLine) {
    const lines = markdown.replace(/\r\n/g, "\n").split("\n");
    const blocks = [];
    let open = null;
    const content = [];
    for (let i = startLine; i < endLine; i++) {
        const line = lines[i] ?? "";
        const fence = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
        if (fence) {
            const marker = fence[1] ?? "";
            const info = (fence[2] ?? "").trim();
            if (open === null) {
                open = { char: marker[0] ?? "`", len: marker.length, info, start: i };
                content.length = 0;
            }
            else if (marker[0] === open.char && marker.length >= open.len && info === "") {
                blocks.push({ info: open.info, content: content.join("\n"), line: open.start });
                open = null;
            }
            else {
                content.push(line);
            }
            continue;
        }
        if (open !== null)
            content.push(line);
    }
    if (open !== null) {
        blocks.push({ info: open.info, content: content.join("\n"), line: open.start });
    }
    return blocks;
}
function firstToken(info) {
    return (info.trim().split(/\s+/)[0] ?? "").toLowerCase();
}
function looksLikeShellBlock(content) {
    const lines = content
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith("#"));
    if (lines.length === 0)
        return false;
    if (lines.some((l) => l.startsWith("$ ")))
        return true;
    let known = 0;
    for (const line of lines) {
        const token = line.split(/\s+/)[0] ?? "";
        const base = token.replace(/^\.\//, "").replace(/^[A-Z_]+=.*$/, "");
        if (KNOWN_COMMANDS.has(base) || /^[A-Z_][A-Z0-9_]*=/.test(line) || token.startsWith("./"))
            known++;
    }
    return known / lines.length >= 0.6;
}
function joinContinuations(lines) {
    const result = [];
    let buffer = "";
    for (const line of lines) {
        if (buffer.length > 0) {
            buffer += " " + line.trim();
        }
        else {
            buffer = line;
        }
        if (/\\\s*$/.test(buffer)) {
            buffer = buffer.replace(/\\\s*$/, "").trimEnd();
            continue;
        }
        result.push(buffer);
        buffer = "";
    }
    if (buffer.trim().length > 0)
        result.push(buffer);
    return result;
}
function joinHeredocs(lines) {
    const result = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? "";
        const heredoc = /<<-?\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/.exec(line);
        if (heredoc && !line.trim().startsWith("#")) {
            const delimiter = heredoc[1] ?? "";
            const parts = [line];
            let j = i + 1;
            for (; j < lines.length; j++) {
                const next = lines[j] ?? "";
                parts.push(next);
                if (next.trim() === delimiter)
                    break;
            }
            if (j < lines.length) {
                result.push(parts.join("\n"));
                i = j;
                continue;
            }
        }
        result.push(line);
    }
    return result;
}
function stripPrompt(line) {
    return line.replace(/^\s*(\$|>|%)\s+/, "");
}
function isPlaceholder(command) {
    return PLACEHOLDER_PATTERNS.some((re) => re.test(command));
}
function isDevCommand(command) {
    return DEV_PATTERNS.some((re) => re.test(command));
}
export function classifyCommand(raw, repoName) {
    let command = raw.trim();
    if (command.length === 0)
        return { kind: "skip", command, reason: "empty" };
    if (command.startsWith("#"))
        return { kind: "skip", command, reason: "comment" };
    command = stripPrompt(command);
    if (command.length === 0)
        return { kind: "skip", command, reason: "empty" };
    if (isPlaceholder(command)) {
        return { kind: "skip", command, reason: "contains a placeholder value" };
    }
    if (/^git\s+clone\b/.test(command)) {
        return { kind: "skip", command, reason: "freshproof already provides a fresh clone" };
    }
    if (/^sudo\b/.test(command)) {
        return { kind: "skip", command, reason: "needs elevated privileges" };
    }
    if (/^(open|xdg-open|start)\s+/.test(command) || /^code\s+\.?$/.test(command)) {
        return { kind: "skip", command, reason: "opens an editor or browser" };
    }
    if (/^cd\s+[^&|;]+$/.test(command)) {
        const target = command.replace(/^cd\s+/, "").trim().replace(/^["']|["']$/g, "");
        if (target === "." || target === ".." || (repoName && (target === repoName || target.endsWith("/" + repoName)))) {
            return { kind: "skip", command, reason: "already inside the fresh clone" };
        }
        return { kind: "skip", command, reason: "changes directory; fold it into the next command or use freshproof.json" };
    }
    const cdPrefix = /^cd\s+([^&|;]+?)\s*&&\s*(.+)$/.exec(command);
    if (cdPrefix) {
        const target = (cdPrefix[1] ?? "").trim().replace(/^["']|["']$/g, "");
        const rest = (cdPrefix[2] ?? "").trim();
        if (target === "." || (repoName && (target === repoName || target.endsWith("/" + repoName)))) {
            command = rest;
        }
    }
    if (isDevCommand(command)) {
        return { kind: "dev", command, reason: "long-running dev server" };
    }
    return { kind: "run", command };
}
function commandsFromBlock(block, repoName) {
    const lang = firstToken(block.info);
    if (!SHELL_LANGS.has(lang))
        return { commands: [], accepted: false };
    if (lang === "" && !looksLikeShellBlock(block.content))
        return { commands: [], accepted: false };
    const rawLines = block.content.replace(/\r\n/g, "\n").split("\n");
    let lines;
    if (PROMPT_LANGS.has(lang)) {
        lines = rawLines.filter((l) => /^\s*(\$|>)\s+/.test(l)).map(stripPrompt);
    }
    else {
        lines = rawLines.filter((l) => {
            const trimmed = l.trim();
            return trimmed.length > 0 && !trimmed.startsWith("#");
        });
    }
    const joined = joinContinuations(joinHeredocs(lines));
    const commands = joined.map((line) => classifyCommand(line, repoName));
    return { commands, accepted: true };
}
function isConsumerInstall(command, names) {
    const m = /^(?:npm\s+(?:install|i|add)|yarn\s+add|pnpm\s+add|bun\s+add|pip3?\s+install|python3?\s+-m\s+pip\s+install|go\s+install|cargo\s+install|gem\s+install|composer\s+require)\s+(.+)$/.exec(command.trim());
    if (!m || !m[1])
        return false;
    const args = m[1].split(/\s+/).filter((a) => !a.startsWith("-"));
    if (args.length === 0)
        return false;
    return args.some((arg) => {
        const pkg = arg.replace(/(.)[@<>=!~].*$/, "$1").toLowerCase();
        return pkg.length > 0 && names.includes(pkg);
    });
}
function scoreSection(section, commands) {
    let score = 0;
    if (STRONG_HEADING.test(section.heading))
        score += 4;
    else if (SETUP_HEADING.test(section.heading))
        score += 2;
    const runnable = commands.filter((c) => c.kind === "run");
    score += Math.min(runnable.length, 6);
    if (runnable.some((c) => /\b(install|ci|i|add|sync|fetch|download|bundle|composer install|pip install|uv sync|poetry install)\b/.test(c.command))) {
        score += 2;
    }
    if (runnable.some((c) => /\b(test|pytest|vitest|jest|cargo test|go test|rspec|phpunit|dotnet test|mvn test)\b/.test(c.command))) {
        score += 1;
    }
    return score;
}
export function extractFromReadme(markdown, repoName, packageName) {
    const empty = { file: null, section: null, commands: [], devCommands: [], skipped: [] };
    const taggedBlocks = extractBlocks(markdown, 0, markdown.split("\n").length).filter((b) => /\bfreshproof\b/i.test(b.info));
    if (taggedBlocks.length > 0) {
        const commands = [];
        const devCommands = [];
        const skipped = [];
        for (const block of taggedBlocks) {
            const parsed = commandsFromBlock({ ...block, info: block.info.replace(/\bfreshproof\b/i, "").trim() }, repoName);
            for (const c of parsed.commands) {
                if (c.kind === "run")
                    commands.push(c.command);
                else if (c.kind === "dev")
                    devCommands.push(c.command);
                else if (c.reason && c.reason !== "empty" && c.reason !== "comment")
                    skipped.push({ command: c.command, reason: c.reason });
            }
        }
        return { file: null, section: "blocks tagged freshproof", commands: [...new Set(commands)], devCommands, skipped };
    }
    const sections = parseSections(markdown);
    let best = null;
    for (const section of sections) {
        if (!SETUP_HEADING.test(section.heading))
            continue;
        const blocks = extractBlocks(markdown, section.startLine + 1, section.endLine);
        const commands = [];
        for (const block of blocks) {
            const parsed = commandsFromBlock(block, repoName);
            if (parsed.accepted)
                commands.push(...parsed.commands);
        }
        const runnable = commands.filter((c) => c.kind === "run");
        if (runnable.length === 0)
            continue;
        const unscoped = packageName?.replace(/^@[^/]+\//, "");
        const consumerNames = [packageName, unscoped, repoName]
            .filter((n) => typeof n === "string" && n.length > 0)
            .map((n) => n.toLowerCase());
        if (/^install/i.test(section.heading) && !STRONG_HEADING.test(section.heading) && runnable.every((c) => isConsumerInstall(c.command, consumerNames))) {
            continue;
        }
        const score = scoreSection(section, commands);
        if (best === null || score > best.score) {
            best = { section, commands, score };
        }
    }
    if (best === null)
        return empty;
    const commands = [];
    const devCommands = [];
    const skipped = [];
    for (const c of best.commands) {
        if (c.kind === "run")
            commands.push(c.command);
        else if (c.kind === "dev")
            devCommands.push(c.command);
        else if (c.reason && c.reason !== "empty" && c.reason !== "comment")
            skipped.push({ command: c.command, reason: c.reason });
    }
    return {
        file: null,
        section: best.section.heading,
        commands: [...new Set(commands)],
        devCommands: [...new Set(devCommands)],
        skipped,
    };
}
export function readReadme(cwd, repoName) {
    const file = findReadmeFile(cwd);
    if (file === null)
        return { file: null, section: null, commands: [], devCommands: [], skipped: [] };
    let markdown = "";
    try {
        markdown = readFileSync(join(cwd, file), "utf8");
    }
    catch {
        return { file, section: null, commands: [], devCommands: [], skipped: [] };
    }
    let packageName;
    try {
        const pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
        if (typeof pkg.name === "string")
            packageName = pkg.name;
    }
    catch {
        packageName = undefined;
    }
    const extraction = extractFromReadme(markdown, repoName, packageName);
    return { ...extraction, file };
}
