import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
const IGNORED_DIRS = new Set([
    "node_modules", ".git", "dist", "build", "out", "coverage", "vendor", ".venv", "venv", "env", "__pycache__",
    ".next", ".nuxt", ".svelte-kit", ".turbo", ".cache", "target", "bin", "obj", ".idea", ".vscode", "tmp", "temp",
    ".freshproof-tmp", "site-packages", ".pytest_cache", ".mypy_cache", ".gradle", "Pods", ".dart_tool",
    "test", "tests", "__tests__", "spec", "specs", "fixtures", "testdata", "examples", "example", "e2e", "cypress",
    "playwright",
]);
const SOURCE_EXTENSIONS = new Set([
    ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".py", ".go", ".rs", ".rb", ".php", ".java",
    ".kt", ".kts", ".cs", ".c", ".h", ".cc", ".cpp", ".hpp", ".swift", ".scala", ".ex", ".exs", ".vue", ".svelte",
    ".astro", ".sh", ".bash", ".zsh", ".ps1", ".toml", ".yaml", ".yml", ".json", ".env", ".tf", ".lua", ".dart",
]);
export function readJson(path) {
    try {
        return JSON.parse(readFileSync(path, "utf8"));
    }
    catch {
        return null;
    }
}
function readText(path) {
    try {
        return readFileSync(path, "utf8");
    }
    catch {
        return null;
    }
}
function firstExisting(cwd, names) {
    for (const name of names) {
        if (existsSync(join(cwd, name)))
            return name;
    }
    return null;
}
export function detectRuntimePin(cwd) {
    const nvmrc = readText(join(cwd, ".nvmrc"));
    if (nvmrc && nvmrc.trim())
        return { file: ".nvmrc", value: nvmrc.trim() };
    const nodeVersion = readText(join(cwd, ".node-version"));
    if (nodeVersion && nodeVersion.trim())
        return { file: ".node-version", value: nodeVersion.trim() };
    const pkg = readJson(join(cwd, "package.json"));
    if (pkg?.engines?.node)
        return { file: "package.json#engines.node", value: pkg.engines.node };
    const pythonVersion = readText(join(cwd, ".python-version"));
    if (pythonVersion && pythonVersion.trim())
        return { file: ".python-version", value: pythonVersion.trim() };
    const toolVersions = readText(join(cwd, ".tool-versions"));
    if (toolVersions && toolVersions.trim())
        return { file: ".tool-versions", value: toolVersions.trim().split("\n")[0] ?? "" };
    const goMod = readText(join(cwd, "go.mod"));
    if (goMod) {
        const m = /^go\s+(\S+)/m.exec(goMod);
        if (m)
            return { file: "go.mod", value: m[1] ?? "" };
    }
    const rustToolchain = readText(join(cwd, "rust-toolchain.toml")) ?? readText(join(cwd, "rust-toolchain"));
    if (rustToolchain && rustToolchain.trim())
        return { file: "rust-toolchain", value: rustToolchain.trim().split("\n")[0] ?? "" };
    return null;
}
export function detectProject(cwd) {
    const pkg = readJson(join(cwd, "package.json"));
    const runtimePin = detectRuntimePin(cwd);
    if (pkg) {
        let packageManager = "npm";
        let lockfile = null;
        if (existsSync(join(cwd, "pnpm-lock.yaml"))) {
            packageManager = "pnpm";
            lockfile = "pnpm-lock.yaml";
        }
        else if (existsSync(join(cwd, "yarn.lock"))) {
            packageManager = "yarn";
            lockfile = "yarn.lock";
        }
        else if (existsSync(join(cwd, "bun.lockb")) || existsSync(join(cwd, "bun.lock"))) {
            packageManager = "bun";
            lockfile = existsSync(join(cwd, "bun.lockb")) ? "bun.lockb" : "bun.lock";
        }
        else if (existsSync(join(cwd, "package-lock.json"))) {
            lockfile = "package-lock.json";
        }
        else if (pkg.packageManager) {
            const name = pkg.packageManager.split("@")[0];
            if (name === "pnpm" || name === "yarn" || name === "bun" || name === "npm")
                packageManager = name;
        }
        const installCommand = packageManager === "pnpm"
            ? "pnpm install"
            : packageManager === "yarn"
                ? "yarn install"
                : packageManager === "bun"
                    ? "bun install"
                    : lockfile === "package-lock.json"
                        ? "npm ci"
                        : "npm install";
        const testScript = pkg.scripts?.test ?? null;
        const hasRealTestScript = testScript !== null &&
            testScript.trim().length > 0 &&
            !/no test specified/i.test(testScript);
        const testCommand = hasRealTestScript
            ? packageManager === "pnpm"
                ? "pnpm test"
                : packageManager === "yarn"
                    ? "yarn test"
                    : packageManager === "bun"
                        ? "bun test"
                        : "npm test"
            : null;
        return { kind: "node", packageManager, lockfile, installCommand, testCommand, testScript, runtimePin };
    }
    if (existsSync(join(cwd, "go.mod"))) {
        return { kind: "go", packageManager: "go", lockfile: existsSync(join(cwd, "go.sum")) ? "go.sum" : null, installCommand: "go mod download", testCommand: "go test ./...", testScript: null, runtimePin };
    }
    if (existsSync(join(cwd, "Cargo.toml"))) {
        return { kind: "rust", packageManager: "cargo", lockfile: existsSync(join(cwd, "Cargo.lock")) ? "Cargo.lock" : null, installCommand: "cargo fetch", testCommand: "cargo test", testScript: null, runtimePin };
    }
    if (existsSync(join(cwd, "pyproject.toml")) || existsSync(join(cwd, "requirements.txt")) || existsSync(join(cwd, "setup.py"))) {
        let installCommand = null;
        let lockfile = null;
        if (existsSync(join(cwd, "uv.lock"))) {
            installCommand = "uv sync";
            lockfile = "uv.lock";
        }
        else if (existsSync(join(cwd, "poetry.lock"))) {
            installCommand = "poetry install";
            lockfile = "poetry.lock";
        }
        else if (existsSync(join(cwd, "requirements.txt"))) {
            installCommand = "pip install -r requirements.txt";
            lockfile = "requirements.txt";
        }
        else if (existsSync(join(cwd, "pyproject.toml"))) {
            installCommand = "pip install -e .";
        }
        const hasPytest = existsSync(join(cwd, "pytest.ini")) ||
            existsSync(join(cwd, "conftest.py")) ||
            existsSync(join(cwd, "tests")) ||
            (readText(join(cwd, "pyproject.toml")) ?? "").includes("pytest");
        const testCommand = existsSync(join(cwd, "manage.py"))
            ? "python manage.py test"
            : hasPytest
                ? "pytest -q"
                : null;
        return { kind: "python", packageManager: "pip", lockfile, installCommand, testCommand, testScript: null, runtimePin };
    }
    if (existsSync(join(cwd, "Gemfile"))) {
        return { kind: "ruby", packageManager: "bundler", lockfile: existsSync(join(cwd, "Gemfile.lock")) ? "Gemfile.lock" : null, installCommand: "bundle install", testCommand: existsSync(join(cwd, "spec")) ? "bundle exec rspec" : null, testScript: null, runtimePin };
    }
    if (existsSync(join(cwd, "composer.json"))) {
        const composer = readJson(join(cwd, "composer.json"));
        const testCommand = composer?.scripts?.test ? "composer test" : existsSync(join(cwd, "phpunit.xml")) || existsSync(join(cwd, "phpunit.xml.dist")) ? "vendor/bin/phpunit" : null;
        return { kind: "php", packageManager: "composer", lockfile: existsSync(join(cwd, "composer.lock")) ? "composer.lock" : null, installCommand: "composer install", testCommand, testScript: null, runtimePin };
    }
    if (existsSync(join(cwd, "pom.xml"))) {
        return { kind: "java", packageManager: "maven", lockfile: null, installCommand: "mvn -q -DskipTests dependency:go-offline", testCommand: "mvn -q test", testScript: null, runtimePin };
    }
    if (existsSync(join(cwd, "build.gradle")) || existsSync(join(cwd, "build.gradle.kts"))) {
        const gradlew = existsSync(join(cwd, "gradlew")) ? "./gradlew" : "gradle";
        return { kind: "java", packageManager: "gradle", lockfile: null, installCommand: null, testCommand: `${gradlew} test`, testScript: null, runtimePin };
    }
    const dotnetFiles = readdirSync(cwd).filter((f) => f.endsWith(".sln") || f.endsWith(".csproj"));
    if (dotnetFiles.length > 0) {
        return { kind: "dotnet", packageManager: "dotnet", lockfile: null, installCommand: "dotnet restore", testCommand: "dotnet test", testScript: null, runtimePin };
    }
    return { kind: "unknown", packageManager: null, lockfile: null, installCommand: null, testCommand: null, testScript: null, runtimePin };
}
export function findEnvExample(cwd) {
    return firstExisting(cwd, [
        ".env.example",
        ".env.sample",
        ".env.template",
        ".env.dist",
        "env.example",
        ".env.local.example",
        "example.env",
    ]);
}
export function parseEnvKeys(content) {
    const keys = [];
    for (const raw of content.replace(/\r\n/g, "\n").split("\n")) {
        const line = raw.trim();
        if (line.length === 0 || line.startsWith("#"))
            continue;
        const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
        if (m && m[1])
            keys.push(m[1]);
    }
    return [...new Set(keys)];
}
export function readEnvFileKeys(path) {
    const content = readText(path);
    return content ? parseEnvKeys(content) : [];
}
const ENV_PATTERNS = [
    /process\.env\.([A-Z][A-Z0-9_]{1,})/g,
    /process\.env\[['"]([A-Z][A-Z0-9_]{1,})['"]\]/g,
    /\benv\.([A-Z][A-Z0-9_]{2,})\b/g,
    /\benv\[['"]([A-Z][A-Z0-9_]{2,})['"]\]/g,
    /import\.meta\.env\.([A-Z][A-Z0-9_]{1,})/g,
    /Deno\.env\.get\(['"]([A-Z][A-Z0-9_]{1,})['"]\)/g,
    /os\.environ(?:\.get)?[\[(]\s*['"]([A-Z][A-Z0-9_]{1,})['"]/g,
    /os\.getenv\(\s*['"]([A-Z][A-Z0-9_]{1,})['"]/g,
    /os\.Getenv\(\s*"([A-Z][A-Z0-9_]{1,})"/g,
    /env::var\(\s*"([A-Z][A-Z0-9_]{1,})"/g,
    /ENV(?:\.fetch)?[\[(]\s*['"]([A-Z][A-Z0-9_]{1,})['"]/g,
    /System\.getenv\(\s*"([A-Z][A-Z0-9_]{1,})"/g,
    /GetEnvironmentVariable\(\s*"([A-Z][A-Z0-9_]{1,})"/g,
];
function walkSourceFiles(cwd, maxFiles = 2500) {
    const results = [];
    const stack = [cwd];
    while (stack.length > 0 && results.length < maxFiles) {
        const dir = stack.pop();
        if (!dir)
            break;
        let entries;
        try {
            entries = readdirSync(dir);
        }
        catch {
            continue;
        }
        for (const entry of entries) {
            if (results.length >= maxFiles)
                break;
            const full = join(dir, entry);
            let stat;
            try {
                stat = statSync(full);
            }
            catch {
                continue;
            }
            if (stat.isDirectory()) {
                if (!IGNORED_DIRS.has(entry))
                    stack.push(full);
                continue;
            }
            if (!stat.isFile() || stat.size > 512 * 1024)
                continue;
            if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(entry))
                continue;
            const ext = extname(entry).toLowerCase();
            if (SOURCE_EXTENSIONS.has(ext) || entry.startsWith(".env"))
                results.push(full);
        }
    }
    return results;
}
const STANDARD_ENV_PATTERNS = [
    /^(CI|NO_COLOR|FORCE_COLOR|TERM|DEBUG|TZ|LANG|LC_[A-Z]+|PATH|HOME|USER|LOGNAME|SHELL|TMP|TEMP|TMPDIR|PWD|PORT)$/,
    /^(GITHUB_|INPUT_|RUNNER_|ACTIONS_|npm_config_|NODE_|NPM_|YARN_|PNPM_|BUN_|COREPACK_|GIT_|FRESHPROOF$|VERCEL|NETLIFY|AWS_|GOOGLE_|AZURE_|DOCKER_)/,
    /^(APPDATA|LOCALAPPDATA|USERPROFILE|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|OS|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|PROGRAMFILES|COMMONPROGRAMFILES|PROGRAMDATA)$/,
];
export function isStandardEnvVar(name) {
    return STANDARD_ENV_PATTERNS.some((re) => re.test(name));
}
export function findEnvReferences(cwd) {
    const refs = [];
    const seen = new Set();
    for (const file of walkSourceFiles(cwd)) {
        const base = file.replace(/\\/g, "/").split("/").pop() ?? "";
        if (/^\.env(\.|$)/.test(base) && !base.endsWith(".example") && !base.endsWith(".sample") && !base.endsWith(".template"))
            continue;
        if (base.endsWith(".json") || base.endsWith(".yaml") || base.endsWith(".yml"))
            continue;
        const content = readText(file);
        if (!content || !/env/i.test(content))
            continue;
        const lines = content.replace(/\r\n/g, "\n").split("\n");
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i] ?? "";
            if (line.trim().startsWith("//") || line.trim().startsWith("#"))
                continue;
            for (const pattern of ENV_PATTERNS) {
                pattern.lastIndex = 0;
                let match;
                while ((match = pattern.exec(line)) !== null) {
                    const name = match[1];
                    if (!name || isStandardEnvVar(name))
                        continue;
                    const key = `${name}@${file}:${i + 1}`;
                    if (seen.has(key))
                        continue;
                    seen.add(key);
                    refs.push({ name, file: relative(cwd, file).replace(/\\/g, "/"), line: i + 1 });
                }
            }
        }
    }
    return refs;
}
export function findReadmeText(cwd) {
    for (const name of ["README.md", "readme.md", "Readme.md", "README.MD", "README.markdown", "README", "CONTRIBUTING.md"]) {
        const text = readText(join(cwd, name));
        if (text)
            return text;
    }
    return "";
}
export function hasCiWorkflow(cwd) {
    const dir = join(cwd, ".github", "workflows");
    try {
        return readdirSync(dir).some((f) => f.endsWith(".yml") || f.endsWith(".yaml"));
    }
    catch {
        return false;
    }
}
