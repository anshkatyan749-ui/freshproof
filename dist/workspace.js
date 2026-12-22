import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, symlinkSync, } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { exec } from "./util.js";
export async function gitInfo(cwd) {
    const top = await exec("git", ["-C", cwd, "rev-parse", "--show-toplevel"]);
    if (top.code !== 0) {
        return { isGit: false, root: cwd, name: basename(cwd), commit: null, dirty: false };
    }
    const root = top.stdout.trim();
    const head = await exec("git", ["-C", root, "rev-parse", "--short", "HEAD"]);
    const status = await exec("git", ["-C", root, "status", "--porcelain"]);
    return {
        isGit: true,
        root,
        name: basename(root),
        commit: head.code === 0 ? head.stdout.trim() : null,
        dirty: status.code === 0 ? status.stdout.trim().length > 0 : false,
    };
}
const NON_GIT_IGNORED_DIRS = new Set([
    "node_modules", ".git", "dist", "build", "out", "coverage", ".next", ".nuxt", ".svelte-kit", ".turbo",
    ".cache", ".venv", "venv", "vendor", "target", "__pycache__", ".pytest_cache", ".mypy_cache", ".gradle",
    "Pods", ".dart_tool", ".freshproof-tmp", ".idea", ".vscode",
]);
const NON_GIT_IGNORED_FILES = [
    /^\.env$/,
    /^\.env\.(local|development|dev|production|prod|test|staging)$/,
    /^\.env\.[\w-]+\.local$/,
    /\.(sqlite|sqlite3|db)$/,
    /^\.DS_Store$/,
    /^Thumbs\.db$/,
    /\.tsbuildinfo$/,
];
function walkAllFiles(root) {
    const results = [];
    const stack = [""];
    while (stack.length > 0) {
        const rel = stack.pop() ?? "";
        const dir = rel ? join(root, rel) : root;
        let entries;
        try {
            entries = readdirSync(dir);
        }
        catch {
            continue;
        }
        for (const entry of entries) {
            const childRel = rel ? `${rel}/${entry}` : entry;
            const full = join(dir, entry);
            let stat;
            try {
                stat = lstatSync(full);
            }
            catch {
                continue;
            }
            if (stat.isDirectory()) {
                if (!NON_GIT_IGNORED_DIRS.has(entry))
                    stack.push(childRel);
                continue;
            }
            if (NON_GIT_IGNORED_FILES.some((re) => re.test(entry)))
                continue;
            results.push(childRel);
        }
    }
    return results;
}
export async function listFilesToCopy(info) {
    if (!info.isGit)
        return walkAllFiles(info.root);
    const res = await exec("git", ["-C", info.root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
    if (res.code !== 0)
        return walkAllFiles(info.root);
    const files = res.stdout.split("\0").filter((f) => f.length > 0);
    return [...new Set(files)];
}
export async function createFreshCopy(root, files) {
    const base = mkdtempSync(join(tmpdir(), "freshproof-"));
    const dir = join(base, "repo");
    mkdirSync(dir, { recursive: true });
    let copied = 0;
    for (const rel of files) {
        const src = join(root, rel);
        const dst = join(dir, rel);
        let stat;
        try {
            stat = lstatSync(src);
        }
        catch {
            continue;
        }
        try {
            mkdirSync(dirname(dst), { recursive: true });
            if (stat.isSymbolicLink()) {
                const link = readlinkSync(src);
                try {
                    symlinkSync(link, dst);
                }
                catch {
                    // Some Windows setups disallow symlinks without extra privileges; fall back to copying the target.
                    if (existsSync(src))
                        copyFileSync(src, dst);
                }
            }
            else if (stat.isFile()) {
                copyFileSync(src, dst);
                if (process.platform !== "win32") {
                    try {
                        chmodSync(dst, stat.mode);
                    }
                    catch {
                        // best effort
                    }
                }
            }
            else {
                continue;
            }
            copied++;
        }
        catch {
            // skip unreadable files
        }
    }
    return { dir, copied };
}
function classifyHidden(path) {
    const clean = path.replace(/\\/g, "/").replace(/\/$/, "");
    const base = clean.split("/").pop() ?? clean;
    if (/^\.env(\..+)?$/.test(base) && !/\.(example|sample|template|dist)$/.test(base))
        return "env";
    if (/\.(pem|key|p12|pfx|keystore)$/.test(base) || /^id_(rsa|ed25519)/.test(base) || /^\.(npmrc|netrc|pypirc)$/.test(base) || /secret|credential/i.test(base))
        return "secret";
    if (["node_modules", ".venv", "venv", "vendor", ".yarn", ".pnpm-store", "site-packages"].includes(base))
        return "deps";
    if (["dist", "build", "out", ".next", ".nuxt", ".svelte-kit", "target", "coverage", ".turbo", ".cache", ".parcel-cache", ".output"].includes(base) || /\.tsbuildinfo$/.test(base))
        return "build";
    if (/\.(sqlite|sqlite3|db)$/.test(base) || base.endsWith(".local") || /^local\./.test(base) || /^local[-_.]/.test(base))
        return "local";
    return null;
}
const HIDDEN_PRIORITY = { env: 0, secret: 1, local: 2, deps: 3, build: 4 };
export async function findHiddenFiles(info, filesToCopy, includeAll = false) {
    const found = [];
    if (info.isGit) {
        const res = await exec("git", ["-C", info.root, "ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"]);
        if (res.code === 0) {
            for (const entry of res.stdout.split("\0")) {
                if (!entry)
                    continue;
                const kind = classifyHidden(entry);
                if (kind && (kind !== "build" || includeAll))
                    found.push({ path: entry.replace(/\/$/, ""), kind });
            }
        }
    }
    else {
        const copySet = new Set(filesToCopy.map((f) => f.replace(/\\/g, "/")));
        let entries = [];
        try {
            entries = readdirSync(info.root);
        }
        catch {
            entries = [];
        }
        for (const entry of entries) {
            if (copySet.has(entry))
                continue;
            const kind = classifyHidden(entry + (existsSync(join(info.root, entry)) && lstatSync(join(info.root, entry)).isDirectory() ? "/" : ""));
            if (kind)
                found.push({ path: entry, kind });
        }
    }
    const seen = new Set();
    const uniqueFound = found.filter((f) => {
        if (seen.has(f.path))
            return false;
        seen.add(f.path);
        return true;
    });
    uniqueFound.sort((a, b) => HIDDEN_PRIORITY[a.kind] - HIDDEN_PRIORITY[b.kind] || a.path.localeCompare(b.path));
    return uniqueFound.slice(0, 16);
}
function which(cmd) {
    const finder = process.platform === "win32" ? "where" : "which";
    const res = spawnSync(finder, [cmd], { encoding: "utf8", windowsHide: true });
    if (res.status === 0) {
        const first = (res.stdout ?? "").split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0);
        if (first)
            return first;
    }
    return null;
}
export function detectShell(explicit) {
    if (explicit) {
        const resolved = existsSync(explicit) ? explicit : which(explicit);
        if (!resolved) {
            throw new Error(`Shell not found: ${explicit}`);
        }
        const base = basename(resolved).toLowerCase().replace(/\.exe$/, "");
        return { path: resolved, kind: base === "cmd" ? "cmd" : base === "sh" ? "sh" : "bash", label: base };
    }
    if (process.platform === "win32") {
        const candidates = [
            process.env.SHELL,
            "C:\\Program Files\\Git\\bin\\bash.exe",
            "C:\\Program Files\\Git\\usr\\bin\\bash.exe",
            "C:\\Program Files (x86)\\Git\\bin\\bash.exe",
            join(process.env.LOCALAPPDATA ?? "", "Programs\\Git\\bin\\bash.exe"),
            join(process.env.LOCALAPPDATA ?? "", "Programs\\Git\\usr\\bin\\bash.exe"),
        ].filter((c) => typeof c === "string" && c.length > 0);
        for (const candidate of candidates) {
            if (existsSync(candidate) && /bash/i.test(basename(candidate))) {
                return { path: candidate, kind: "bash", label: "bash" };
            }
        }
        const foundBash = which("bash");
        if (foundBash)
            return { path: foundBash, kind: "bash", label: "bash" };
        const foundSh = which("sh");
        if (foundSh)
            return { path: foundSh, kind: "sh", label: "sh" };
        return { path: process.env.ComSpec ?? "cmd.exe", kind: "cmd", label: "cmd" };
    }
    const foundBash = which("bash");
    if (foundBash)
        return { path: foundBash, kind: "bash", label: "bash" };
    const foundSh = which("sh");
    if (foundSh)
        return { path: foundSh, kind: "sh", label: "sh" };
    return { path: "/bin/sh", kind: "sh", label: "sh" };
}
const WIN_KEEP_EXACT = ["SystemRoot", "windir", "ComSpec", "PATHEXT", "OS", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS", "ProgramFiles", "ProgramFiles(x86)", "CommonProgramFiles", "CommonProgramFiles(x86)", "ProgramData"];
const POSIX_KEEP = ["USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "LC_CTYPE", "TZ"];
export function buildCleanEnv(options) {
    const { originalEnv, home, tmp } = options;
    const env = {};
    if (process.platform === "win32") {
        for (const key of WIN_KEEP_EXACT) {
            const found = Object.keys(originalEnv).find((k) => k.toLowerCase() === key.toLowerCase());
            if (found && originalEnv[found] !== undefined)
                env[key] = originalEnv[found];
        }
        const pathKey = Object.keys(originalEnv).find((k) => k.toLowerCase() === "path");
        if (pathKey && originalEnv[pathKey] !== undefined)
            env.PATH = originalEnv[pathKey];
        env.USERPROFILE = home;
        env.HOME = home;
        env.APPDATA = join(home, "AppData", "Roaming");
        env.LOCALAPPDATA = join(home, "AppData", "Local");
        env.TEMP = tmp;
        env.TMP = tmp;
        const origLocalAppData = Object.keys(originalEnv).find((k) => k.toLowerCase() === "localappdata");
        const npmCache = originalEnv.npm_config_cache ??
            (origLocalAppData && originalEnv[origLocalAppData] ? join(originalEnv[origLocalAppData] ?? "", "npm-cache") : undefined);
        if (npmCache && existsSync(npmCache))
            env.npm_config_cache = npmCache;
    }
    else {
        for (const key of POSIX_KEEP) {
            if (originalEnv[key] !== undefined)
                env[key] = originalEnv[key];
        }
        env.PATH = originalEnv.PATH ?? "/usr/local/bin:/usr/bin:/bin";
        env.HOME = home;
        env.TMPDIR = tmp;
        env.SHELL = originalEnv.SHELL ?? "/bin/bash";
        if (!env.LANG)
            env.LANG = "C.UTF-8";
        const npmCacheHome = originalEnv.npm_config_cache ?? (originalEnv.HOME ? join(originalEnv.HOME, ".npm") : undefined);
        if (npmCacheHome && existsSync(npmCacheHome))
            env.npm_config_cache = npmCacheHome;
    }
    env.TERM = "dumb";
    env.NO_COLOR = "1";
    env.FORCE_COLOR = "0";
    env.CI = "1";
    env.FRESHPROOF = "1";
    env.GIT_TERMINAL_PROMPT = "0";
    env.COREPACK_ENABLE_DOWNLOAD_PROMPT = "0";
    for (const name of options.inherit ?? []) {
        const value = originalEnv[name];
        if (value !== undefined)
            env[name] = value;
    }
    for (const [key, value] of Object.entries(options.extra ?? {})) {
        env[key] = value;
    }
    return env;
}
export function scrubbedVarCount(originalEnv, cleanEnv) {
    const cleanLower = new Set(Object.keys(cleanEnv).map((k) => k.toLowerCase()));
    let count = 0;
    for (const key of Object.keys(originalEnv).map((k) => k.toLowerCase())) {
        if (cleanLower.has(key))
            continue;
        if (/^(npm_|nvm_|volta_|fnm_|asdf_|__cf|term_program|ssh_|gnupg)/.test(key))
            continue;
        count++;
    }
    return count;
}
