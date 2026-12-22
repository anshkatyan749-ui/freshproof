export type ProjectKind = "node" | "python" | "go" | "rust" | "ruby" | "php" | "java" | "dotnet" | "unknown";
export interface ProjectInfo {
    kind: ProjectKind;
    packageManager: string | null;
    lockfile: string | null;
    installCommand: string | null;
    testCommand: string | null;
    testScript: string | null;
    runtimePin: {
        file: string;
        value: string;
    } | null;
}
export declare function readJson<T>(path: string): T | null;
export declare function detectRuntimePin(cwd: string): {
    file: string;
    value: string;
} | null;
export declare function detectProject(cwd: string): ProjectInfo;
export declare function findEnvExample(cwd: string): string | null;
export declare function parseEnvKeys(content: string): string[];
export declare function readEnvFileKeys(path: string): string[];
export interface EnvReference {
    name: string;
    file: string;
    line: number;
}
export declare function isStandardEnvVar(name: string): boolean;
export declare function findEnvReferences(cwd: string): EnvReference[];
export declare function findReadmeText(cwd: string): string;
export declare function hasCiWorkflow(cwd: string): boolean;
