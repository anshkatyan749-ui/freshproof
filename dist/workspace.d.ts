import type { HiddenFile } from "./types.ts";
export interface GitInfo {
    isGit: boolean;
    root: string;
    name: string;
    commit: string | null;
    dirty: boolean;
}
export declare function gitInfo(cwd: string): Promise<GitInfo>;
export declare function listFilesToCopy(info: GitInfo): Promise<string[]>;
export declare function createFreshCopy(root: string, files: string[]): Promise<{
    dir: string;
    copied: number;
}>;
export declare function findHiddenFiles(info: GitInfo, filesToCopy: string[], includeAll?: boolean): Promise<HiddenFile[]>;
export interface ShellInfo {
    path: string;
    kind: "bash" | "sh" | "cmd";
    label: string;
}
export declare function detectShell(explicit?: string): ShellInfo;
export interface CleanEnvOptions {
    originalEnv: NodeJS.ProcessEnv;
    home: string;
    tmp: string;
    extra?: Record<string, string>;
    inherit?: string[];
    repoDir?: string;
}
export declare function buildCleanEnv(options: CleanEnvOptions): NodeJS.ProcessEnv;
export declare function scrubbedVarCount(originalEnv: NodeJS.ProcessEnv, cleanEnv: NodeJS.ProcessEnv): number;
