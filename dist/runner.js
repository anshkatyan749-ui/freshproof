import { spawn } from "node:child_process";
import { tail } from "./util.js";
export function killTree(pid) {
    if (!pid)
        return;
    if (process.platform === "win32") {
        try {
            spawn("taskkill", ["/pid", String(pid), "/t", "/f"], { stdio: "ignore", windowsHide: true });
        }
        catch {
            // ignore
        }
        return;
    }
    try {
        process.kill(-pid, "SIGKILL");
    }
    catch {
        try {
            process.kill(pid, "SIGKILL");
        }
        catch {
            // ignore
        }
    }
}
export function runCommand(options) {
    const { command, cwd, env, shell, timeoutMs } = options;
    return new Promise((resolve) => {
        const started = Date.now();
        let output = "";
        let timedOut = false;
        let finished = false;
        const append = (chunk) => {
            output += chunk.toString();
            if (output.length > 256 * 1024)
                output = output.slice(output.length - 128 * 1024);
        };
        const useCmd = shell.kind === "cmd";
        const args = useCmd
            ? ["/d", "/s", "/c", `"${command.replace(/"/g, '\\"')}"`]
            : ["-c", command];
        let child;
        try {
            child = spawn(shell.path, args, {
                cwd,
                env,
                windowsHide: true,
                stdio: ["ignore", "pipe", "pipe"],
                windowsVerbatimArguments: useCmd,
                detached: process.platform !== "win32",
            });
        }
        catch (error) {
            resolve({
                status: "failed",
                exitCode: null,
                durationMs: Date.now() - started,
                output: `Failed to start shell: ${String(error.message ?? error)}`,
            });
            return;
        }
        const timer = setTimeout(() => {
            timedOut = true;
            killTree(child.pid);
            setTimeout(() => killTree(child.pid), 1500);
        }, timeoutMs);
        const done = (status, exitCode, extra) => {
            if (finished)
                return;
            finished = true;
            clearTimeout(timer);
            resolve({
                status,
                exitCode,
                durationMs: Date.now() - started,
                output: extra ? `${output}\n${extra}` : output,
            });
        };
        child.stdout?.on("data", append);
        child.stderr?.on("data", append);
        child.on("error", (error) => {
            done("failed", null, `Failed to start shell: ${error.message}`);
        });
        child.on("close", (code) => {
            if (timedOut) {
                done("timed_out", code);
            }
            else if (code === 0) {
                done("passed", 0);
            }
            else {
                done("failed", code);
            }
        });
    });
}
export async function runPlan(options) {
    const { steps, cwd, env, shell, timeoutMs } = options;
    const results = [];
    let failed = false;
    for (const step of steps) {
        if (step.skipReason !== undefined) {
            results.push({
                command: step.command,
                kind: step.kind,
                origin: step.origin,
                status: "skipped",
                exitCode: null,
                durationMs: 0,
                outputTail: "",
                skipReason: step.skipReason,
            });
            continue;
        }
        if (failed) {
            results.push({
                command: step.command,
                kind: step.kind,
                origin: step.origin,
                status: "skipped",
                exitCode: null,
                durationMs: 0,
                outputTail: "",
                skipReason: "an earlier step failed",
            });
            continue;
        }
        const stepCwd = step.cwd ? `${cwd}/${step.cwd.replace(/^[./\\]+/, "")}` : cwd;
        const outcome = await runCommand({ command: step.command, cwd: stepCwd, env, shell, timeoutMs });
        results.push({
            command: step.command,
            kind: step.kind,
            origin: step.origin,
            status: outcome.status,
            exitCode: outcome.exitCode,
            durationMs: outcome.durationMs,
            outputTail: tail(outcome.output, 6000),
        });
        if (outcome.status === "failed" || outcome.status === "timed_out")
            failed = true;
    }
    return results;
}
export function failedStepIndex(results) {
    const index = results.findIndex((r) => r.status === "failed" || r.status === "timed_out");
    return index === -1 ? null : index;
}
