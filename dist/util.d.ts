export declare function readPackageVersion(): string;
export declare function exec(file: string, args: string[], options?: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
    input?: string;
}): Promise<{
    code: number | null;
    stdout: string;
    stderr: string;
    error?: NodeJS.ErrnoException;
}>;
export declare function tail(text: string, maxChars?: number): string;
export declare function formatDuration(ms: number): string;
export declare function stripAnsi(text: string): string;
export declare function lastLines(text: string, count: number): string[];
export declare function exists(path: string): boolean;
export declare function unique<T>(items: T[]): T[];
export declare function pluralize(count: number, singular: string, plural?: string): string;
export declare function indentLines(text: string, spaces: number): string;
