export type StepKind = "setup" | "test" | "dev";
export type StepOrigin = "readme" | "config" | "flags" | "auto";
export type StepStatus = "passed" | "failed" | "skipped" | "timed_out";
export interface PlanStep {
    command: string;
    kind: StepKind;
    origin: StepOrigin;
    cwd?: string;
    skipReason?: string;
}
export interface StepResult {
    command: string;
    kind: StepKind;
    origin: StepOrigin;
    status: StepStatus;
    exitCode: number | null;
    durationMs: number;
    outputTail: string;
    skipReason?: string;
}
export interface WarmResult {
    ran: boolean;
    command: string | null;
    ok: boolean | null;
    exitCode: number | null;
    durationMs: number;
    outputTail: string;
    reason?: string;
}
export interface HiddenFile {
    path: string;
    kind: "env" | "secret" | "deps" | "build" | "local";
}
export interface Evidence {
    label: string;
    detail: string;
}
export interface Diagnosis {
    code: string;
    title: string;
    summary: string;
    evidence: Evidence[];
    suggestions: string[];
}
export interface Plan {
    source: StepOrigin;
    sourceLabel: string;
    steps: PlanStep[];
    testCommand: string | null;
    notes: string[];
}
export interface FreshproofConfig {
    steps?: Array<string | {
        run: string;
        cwd?: string;
        name?: string;
    }>;
    test?: string | null;
    timeoutSec?: number;
    env?: Record<string, string>;
    inheritEnv?: string[];
    readme?: string | false;
    warm?: boolean;
}
export interface RunOptions {
    cwd: string;
    steps?: string[];
    test?: string | null;
    timeoutSec?: number;
    keep?: boolean;
    warm?: boolean;
    shell?: string;
    configPath?: string;
    noReadme?: boolean;
    noTest?: boolean;
    env?: Record<string, string>;
    inheritEnv?: string[];
    color?: boolean;
    quiet?: boolean;
}
export interface RunReport {
    schemaVersion: 1;
    tool: {
        name: string;
        version: string;
    };
    repo: {
        name: string;
        root: string;
        commit: string | null;
        dirty: boolean;
        isGit: boolean;
    };
    startedAt: string;
    durationMs: number;
    plan: Plan;
    warm: WarmResult;
    cold: {
        ok: boolean;
        dir: string | null;
        kept: boolean;
        durationMs: number;
        steps: StepResult[];
        failedStepIndex: number | null;
        filesCopied: number;
    };
    hidden: HiddenFile[];
    diagnosis: Diagnosis | null;
    verdict: "verified" | "broken" | "works-on-my-machine" | "setup-only";
    headline: string;
}
export interface DoctorCheck {
    id: string;
    title: string;
    status: "pass" | "warn" | "fail" | "info";
    detail: string;
    hint?: string;
}
export interface DoctorReport {
    schemaVersion: 1;
    repo: string;
    score: number;
    maxScore: number;
    checks: DoctorCheck[];
}
