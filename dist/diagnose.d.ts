import type { EnvReference, ProjectInfo } from "./detect.ts";
import type { Diagnosis, HiddenFile, Plan, StepResult, WarmResult } from "./types.ts";
export interface DiagnoseInput {
    cwd: string;
    project: ProjectInfo;
    plan: Plan;
    steps: StepResult[];
    warm: WarmResult;
    hidden: HiddenFile[];
    originalEnv: NodeJS.ProcessEnv;
    readmeFile: string | null;
    readmeText: string;
    envExampleFile: string | null;
    envExampleKeys: string[];
    envRefs: EnvReference[];
    timeoutSec: number;
}
export declare function diagnoseFailure(input: DiagnoseInput): Diagnosis | null;
