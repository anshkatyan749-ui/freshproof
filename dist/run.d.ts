import { renderMarkdown, renderTerminal } from "./report.ts";
import type { FreshproofConfig, RunOptions, RunReport } from "./types.ts";
export declare class FreshproofError extends Error {
}
export declare function loadConfig(root: string, configPath?: string): {
    config: FreshproofConfig | null;
    path: string | null;
};
export declare function runFreshproof(options: RunOptions): Promise<RunReport>;
export { renderMarkdown, renderTerminal };
