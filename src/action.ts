import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { renderMarkdown, renderTerminal, runFreshproof } from "./run.ts";

const MARKER = "<!-- freshproof:comment -->";

function getInput(name: string): string | undefined {
  const value = process.env[`INPUT_${name.toUpperCase().replace(/ /g, "_")}`];
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

async function api(method: string, path: string, token: string, body?: unknown): Promise<unknown> {
  const base = process.env.GITHUB_API_URL ?? "https://api.github.com";
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "freshproof-action",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
  }
  const text = await res.text();
  return text.length > 0 ? JSON.parse(text) : null;
}

function prNumberFromEvent(): number | null {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath || !existsSync(eventPath)) return null;
  try {
    const event = JSON.parse(readFileSync(eventPath, "utf8")) as {
      pull_request?: { number?: number };
      issue?: { number?: number; pull_request?: unknown };
      number?: number;
    };
    if (event.pull_request?.number) return event.pull_request.number;
    if (event.issue?.number && event.issue.pull_request) return event.issue.number;
    return null;
  } catch {
    return null;
  }
}

async function upsertComment(markdown: string): Promise<void> {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  const pr = prNumberFromEvent();
  if (!token || !repo || !pr) return;
  const body = `${markdown}\n${MARKER}`;
  try {
    const comments = (await api("GET", `/repos/${repo}/issues/${pr}/comments?per_page=100`, token)) as Array<{
      id: number;
      body?: string;
      user?: { login?: string; type?: string };
    }>;
    const existing = comments.find((c) => (c.body ?? "").includes(MARKER));
    if (existing) {
      await api("PATCH", `/repos/${repo}/issues/comments/${existing.id}`, token, { body });
    } else {
      await api("POST", `/repos/${repo}/issues/${pr}/comments`, token, { body });
    }
  } catch (error) {
    console.log(`freshproof: could not post PR comment (${(error as Error).message})`);
  }
}

async function main(): Promise<void> {
  const stepsInput = getInput("steps");
  const steps = stepsInput
    ? stepsInput
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
    : undefined;
  const testInput = getInput("test");
  const timeoutInput = getInput("timeout");
  const timeoutSec = timeoutInput && Number.isFinite(Number(timeoutInput)) ? Number(timeoutInput) : undefined;
  const shouldComment = getInput("comment") !== "false";
  const failOnError = getInput("fail-on-error") !== "false";

  const report = await runFreshproof({
    cwd: process.env.GITHUB_WORKSPACE ?? process.cwd(),
    steps,
    test: testInput,
    timeoutSec,
    warm: false,
    color: false,
  });

  console.log(renderTerminal(report, false));
  const markdown = renderMarkdown(report);

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown + "\n", "utf8");
  }
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `verdict=${report.verdict}\nok=${report.cold.ok}\nduration-ms=${report.cold.durationMs}\n`,
      "utf8"
    );
  }
  if (shouldComment) {
    await upsertComment(markdown);
  }
  if (!report.cold.ok && failOnError) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`freshproof action failed: ${(error as Error).stack ?? error}`);
  process.exitCode = 1;
});
