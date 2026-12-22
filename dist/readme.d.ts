export interface SkippedCommand {
    command: string;
    reason: string;
}
export interface ReadmeExtraction {
    file: string | null;
    section: string | null;
    commands: string[];
    devCommands: string[];
    skipped: SkippedCommand[];
}
export declare function findReadmeFile(cwd: string): string | null;
export interface ClassifiedCommand {
    kind: "run" | "dev" | "skip";
    command: string;
    reason?: string;
}
export declare function classifyCommand(raw: string, repoName?: string): ClassifiedCommand;
export declare function extractFromReadme(markdown: string, repoName?: string, packageName?: string): ReadmeExtraction;
export declare function readReadme(cwd: string, repoName?: string): ReadmeExtraction;
