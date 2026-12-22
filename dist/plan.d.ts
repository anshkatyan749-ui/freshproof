import type { ProjectInfo } from "./detect.ts";
import type { ReadmeExtraction } from "./readme.ts";
import type { FreshproofConfig, Plan, RunOptions } from "./types.ts";
export interface BuildPlanInput {
    project: ProjectInfo;
    config: FreshproofConfig | null;
    options: RunOptions;
    readme: ReadmeExtraction;
}
export declare function resolveTestCommand(input: BuildPlanInput): string | null;
export declare function buildPlan(input: BuildPlanInput): Plan;
