import { formatDuration, stripAnsi } from "./util.js";
export function makePainter(color) {
    const wrap = (open, close) => (s) => (color ? `\u001b[${open}m${s}\u001b[${close}m` : s);
    return {
        color,
        bold: wrap("1", "22"),
        dim: wrap("2", "22"),
        green: wrap("32", "39"),
        red: wrap("31", "39"),
        yellow: wrap("33", "39"),
        cyan: wrap("36", "39"),
        magenta: wrap("35", "39"),
    };
}
function statusSymbol(status, p) {
    switch (status) {
        case "passed":
            return p.green("✓");
        case "failed":
            return p.red("✗");
        case "timed_out":
            return p.red("✗");
        case "skipped":
            return p.dim("–");
    }
}
function padVisible(text, width) {
    const len = stripAnsi(text).length;
    return len >= width ? text : text + " ".repeat(width - len);
}
function truncateCommand(command, width) {
    const single = command.split("\n")[0] ?? command;
    const suffix = command.includes("\n") ? " …" : "";
    if (single.length + suffix.length <= width)
        return single + suffix;
    return single.slice(0, Math.max(1, width - 1 - suffix.length)) + "…" + suffix;
}
function verdictMark(report, p) {
    if (report.verdict === "verified" || report.verdict === "setup-only")
        return p.green("✓");
    return p.red("✗");
}
function renderDiagnosis(d, p, lines) {
    lines.push("");
    lines.push(`  ${p.bold("Why it broke")}`);
    lines.push(`  ${p.bold(d.title)}`);
    lines.push(`  ${d.summary}`);
    if (d.evidence.length > 0) {
        lines.push("");
        const width = Math.max(...d.evidence.map((e) => e.label.length)) + 2;
        for (const e of d.evidence) {
            lines.push(`  ${p.dim(padVisible(e.label, width))}${e.detail}`);
        }
    }
    if (d.suggestions.length > 0) {
        lines.push("");
        lines.push(`  ${p.bold("Fix")}`);
        d.suggestions.forEach((s, i) => lines.push(`  ${p.cyan(String(i + 1))}. ${s}`));
    }
}
export function renderTerminal(report, color) {
    const p = makePainter(color);
    const lines = [];
    const { repo, plan, warm, cold } = report;
    const version = report.tool.version;
    const commit = repo.commit ? ` @ ${repo.commit}${repo.dirty ? "*" : ""}` : "";
    lines.push(`${p.bold("freshproof")} ${p.dim(version)} · ${p.bold(repo.name)}${p.dim(commit)}`);
    lines.push(p.dim(`steps: ${plan.sourceLabel}`));
    if (warm.ran || plan.testCommand) {
        lines.push("");
        if (warm.ran && warm.command) {
            const ok = warm.ok === true;
            const mark = ok ? p.green("✓") : p.red("✗");
            const label = ok ? "passes in your workspace" : "fails in your workspace too";
            lines.push(`  ${p.bold("WARM")}  ${mark} ${padVisible(warm.command, 34)} ${p.dim(formatDuration(warm.durationMs).padStart(7))}  ${ok ? p.dim(label) : p.red(label)}`);
        }
        else if (warm.reason) {
            lines.push(`  ${p.bold("WARM")}  ${p.dim(`– skipped (${warm.reason})`)}`);
        }
        if (cold.steps.length > 0) {
            const ok = cold.ok;
            const mark = ok ? p.green("✓") : p.red("✗");
            const label = ok ? "passes in a fresh clone" : "fails in a fresh clone";
            const testCmd = plan.testCommand ?? (cold.steps[cold.steps.length - 1]?.command ?? "steps");
            lines.push(`  ${p.bold("COLD")}  ${mark} ${padVisible(testCmd, 34)} ${p.dim(formatDuration(cold.durationMs).padStart(7))}  ${ok ? p.dim(label) : p.red(label)}`);
        }
    }
    if (cold.steps.length > 0) {
        lines.push("");
        const cmdWidth = Math.min(Math.max(...cold.steps.map((s) => (s.command.split("\n")[0] ?? s.command).length + (s.command.includes("\n") ? 2 : 0)), 16), 42);
        cold.steps.forEach((step, index) => {
            const num = String(index + 1).padStart(2);
            const sym = statusSymbol(step.status, p);
            const cmd = truncateCommand(step.command, cmdWidth);
            const time = step.status === "skipped" ? "" : formatDuration(step.durationMs);
            const extra = step.status === "skipped"
                ? p.dim(step.skipReason ?? "skipped")
                : step.status === "timed_out"
                    ? p.red("timed out")
                    : step.status === "failed"
                        ? p.red(`exit ${step.exitCode ?? "?"}`)
                        : "";
            lines.push(`  ${p.dim(num)}  ${sym}  ${p.bold(padVisible(cmd, cmdWidth))}  ${p.dim(time.padStart(7))}  ${extra}`.trimEnd());
            if (step.status === "failed" || step.status === "timed_out") {
                const tail = stripAnsi(step.outputTail)
                    .replace(/\r\n/g, "\n")
                    .split("\n")
                    .map((l) => l.trimEnd())
                    .filter((l) => l.trim().length > 0 && !/^at\s+/.test(l.trim()) && !/^node:internal/.test(l.trim()) && !/^Traceback/.test(l.trim()))
                    .slice(-3);
                for (const t of tail)
                    lines.push(`        ${p.dim(t.length > 110 ? t.slice(0, 109) + "…" : t)}`);
            }
        });
    }
    lines.push("");
    lines.push(`  ${verdictMark(report, p)} ${p.bold(report.headline)}`);
    if (report.diagnosis)
        renderDiagnosis(report.diagnosis, p, lines);
    if (plan.notes.length > 0) {
        lines.push("");
        for (const note of plan.notes)
            lines.push(`  ${p.dim("Note:")} ${note}`);
    }
    if (cold.dir) {
        lines.push("");
        lines.push(p.dim(`  fresh clone: ${cold.dir}${cold.kept ? " (kept)" : ""}`));
    }
    return lines.join("\n");
}
function mdEscape(text) {
    return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}
export function renderMarkdown(report) {
    const lines = [];
    const mark = report.verdict === "verified" || report.verdict === "setup-only" ? "✅" : "❌";
    lines.push(`### ${mark} freshproof: ${report.headline}`);
    lines.push("");
    const commit = report.repo.commit ? ` @ \`${report.repo.commit}${report.repo.dirty ? "*" : ""}\`` : "";
    lines.push(`**Repo:** \`${report.repo.name}\`${commit}  `);
    lines.push(`**Steps:** ${report.plan.sourceLabel} · ${report.plan.steps.length} step${report.plan.steps.length === 1 ? "" : "s"}  `);
    if (report.warm.ran && report.warm.command) {
        lines.push(`**Warm workspace:** ${report.warm.ok ? "✅ pass" : "❌ fail"} \`${report.warm.command}\` (${formatDuration(report.warm.durationMs)})  `);
    }
    if (report.cold.steps.length > 0) {
        lines.push(`**Fresh clone:** ${report.cold.ok ? "✅ pass" : "❌ fail"} (${formatDuration(report.cold.durationMs)})  `);
    }
    lines.push("");
    if (report.cold.steps.length > 0) {
        lines.push("| # | Step | Result | Time |");
        lines.push("|---|------|--------|------|");
        report.cold.steps.forEach((s, i) => {
            const symbol = s.status === "passed" ? "✓ passed" : s.status === "failed" ? `✗ failed${s.exitCode !== null ? ` (${s.exitCode})` : ""}` : s.status === "timed_out" ? "✗ timed out" : `– skipped${s.skipReason ? ` (${s.skipReason})` : ""}`;
            lines.push(`| ${i + 1} | \`${mdEscape(s.command.split("\n")[0] ?? s.command)}\` | ${symbol} | ${s.status === "skipped" ? "" : formatDuration(s.durationMs)} |`);
        });
        lines.push("");
    }
    if (report.diagnosis) {
        const d = report.diagnosis;
        lines.push(`#### Why it broke`);
        lines.push("");
        lines.push(`**${d.title}** — ${d.summary}`);
        lines.push("");
        for (const e of d.evidence)
            lines.push(`- **${e.label}:** ${e.detail}`);
        lines.push("");
        lines.push(`#### Fix`);
        d.suggestions.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
        lines.push("");
    }
    if (report.plan.notes.length > 0) {
        for (const note of report.plan.notes)
            lines.push(`> Note: ${note}`);
        lines.push("");
    }
    return lines.join("\n");
}
export function renderDoctorTerminal(report, color) {
    const p = makePainter(color);
    const lines = [];
    lines.push(`${p.bold("freshproof doctor")} · ${p.bold(report.repo)}`);
    lines.push("");
    const width = Math.max(...report.checks.map((c) => c.title.length)) + 2;
    for (const check of report.checks) {
        const mark = check.status === "pass" ? p.green("✓") : check.status === "warn" ? p.yellow("!") : check.status === "fail" ? p.red("✗") : p.dim("·");
        lines.push(`  ${mark} ${p.bold(padVisible(check.title, width))} ${check.detail}`);
        if (check.hint)
            lines.push(`    ${p.dim(" ".repeat(width) + check.hint)}`);
    }
    lines.push("");
    const ratio = report.maxScore > 0 ? report.score / report.maxScore : 1;
    const pct = Math.round(ratio * 100);
    const colorize = pct >= 80 ? p.green : pct >= 50 ? p.yellow : p.red;
    lines.push(`  ${p.bold("Onboarding readiness:")} ${colorize(`${report.score}/${report.maxScore} (${pct}%)`)}`);
    return lines.join("\n");
}
