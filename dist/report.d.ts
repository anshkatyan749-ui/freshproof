import type { DoctorReport, RunReport } from "./types.ts";
export interface Painter {
    color: boolean;
    bold(s: string): string;
    dim(s: string): string;
    green(s: string): string;
    red(s: string): string;
    yellow(s: string): string;
    cyan(s: string): string;
    magenta(s: string): string;
}
export declare function makePainter(color: boolean): Painter;
export declare function renderTerminal(report: RunReport, color: boolean): string;
export declare function renderMarkdown(report: RunReport): string;
export declare function renderDoctorTerminal(report: DoctorReport, color: boolean): string;
