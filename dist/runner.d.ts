import type { PlanStep, StepResult, StepStatus } from "./types.ts";
import type { ShellInfo } from "./workspace.ts";
export interface CommandOutcome {
    status: StepStatus;
    exitCode: number | null;
    durationMs: number;
    output: string;
}
export declare function killTree(pid: number | undefined): void;
export declare function runCommand(options: {
    command: string;
    cwd: string;
    env: NodeJS.ProcessEnv;
    shell: ShellInfo;
    timeoutMs: number;
}): Promise<CommandOutcome>;
export declare function runPlan(options: {
    steps: PlanStep[];
    cwd: string;
    env: NodeJS.ProcessEnv;
    shell: ShellInfo;
    timeoutMs: number;
}): Promise<StepResult[]>;
export declare function failedStepIndex(results: StepResult[]): number | null;
