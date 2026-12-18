// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-runner.ts: runs one headless Claude stage of the software factory through the user's
// shell (shell-run.ts) and reads its stream-json output: the last line of type "result" holds the
// structured answer, the cost and the permission denials. A live stdout hook keeps the log file
// current and reads the result as it arrives, because the shell runner keeps only the first 4 MB
// of stdout and a long builder run can print more than that before its result.

import type { ShellRun, ShellResult } from '../shell-run';
import { claudeArgs } from './claude-args';
import type { ClaudeStageSpec } from './claude-args';
import { claudeFailure } from './claude-errors';
import type { ClaudeFailure } from './claude-errors';
import { createLogFilter, isDict, num, stderrTail } from './stage-stream';
import type { Dict } from './stage-stream';

interface ClaudeRunnerDeps {
  run: (spec: ShellRun) => Promise<ShellResult>;
  /** The path or the name of the claude program. */
  binary: string;
  /** Appends text to a file (the stage's live log). */
  appendLog?: (file: string, text: string) => void;
  /** The time in milliseconds (the time a limit ends is read against it); the clock when left out. */
  now?: () => number;
}

/** What a stage run comes down to. */
interface ClaudeStageResult {
  ok: boolean;
  /** The structured answer, when the CLI gave an object. */
  structured: Record<string, unknown> | null;
  costUsd: number;
  sessionId: string | null;
  /** The tool calls the CLI was refused: the tool, and its command when it has one. */
  denials: string[];
  durationMs: number;
  /** Plain words about what went wrong, null when ok. */
  error: string | null;
  timedOut: boolean;
  cancelled: boolean;
  /** Why the run failed when the CLI's own words say (a used-up limit, a login, a rate limit, a busy service); left out otherwise. */
  errorKind?: ClaudeFailure['errorKind'];
  /** When a used-up limit ends (ISO), when the CLI says. */
  resetsAt?: string;
}

/** The line as a result object, or null for anything else (not JSON, another type of line). */
function resultOf(line: string): Dict | null {
  try {
    const parsed: unknown = JSON.parse(line);
    return isDict(parsed) && parsed.type === 'result' ? parsed : null;
  } catch {
    return null;
  }
}

/** Reads the lines of a stream as it comes, in pieces of any size, and keeps the last result line. */
function createResultReader(): { push: (chunk: string) => void; result: () => Dict | null } {
  let pending = '';
  let last: Dict | null = null;
  const take = (line: string): void => { last = resultOf(line) || last; };
  return {
    push(chunk) {
      const lines = (pending + chunk).split('\n');
      pending = lines.pop() as string;
      lines.forEach(take);
    },
    result() {
      take(pending);
      pending = '';
      return last;
    },
  };
}

/** The refused tool calls of a result, as "Tool: command" or just the tool. */
function denialsOf(result: Dict): string[] {
  const list = Array.isArray(result.permission_denials) ? result.permission_denials as unknown[] : [];
  return list.filter(isDict).map((denial) => {
    const tool = typeof denial.tool_name === 'string' ? denial.tool_name : 'unknown tool';
    const command = isDict(denial.tool_input) ? denial.tool_input.command : undefined;
    return typeof command === 'string' ? `${tool}: ${command}` : tool;
  });
}

/** The subtypes the CLI reports that say more in plain words than by their name. */
const PLAIN_SUBTYPES: ReadonlyMap<string, string> = new Map([
  ['error_max_structured_output_retries', 'The model could not give its answer in the required shape after several tries.'],
]);

/** What the CLI said when it reported an error: its subtype and its text (or the plain words of a subtype that has them). */
function reportedError(result: Dict): string {
  const subtype = typeof result.subtype === 'string' && result.subtype !== 'success' ? result.subtype : '';
  const plain = PLAIN_SUBTYPES.get(subtype);
  if (plain !== undefined) return plain;
  const text = typeof result.result === 'string' ? result.result.trim() : '';
  return [subtype, text].filter(Boolean).join(': ') || 'The CLI reported an error.';
}

/** Why a run that is not ok is not, in plain words. */
function failure(shell: ShellResult, result: Dict | null, timeoutMs: number): string {
  if (shell.timedOut) return `Timed out after ${Math.round(timeoutMs / 1000)} seconds.`;
  if (shell.cancelled) return 'Cancelled.';
  if (!result) {
    const tail = stderrTail(shell.stderr);
    return [`No result from the CLI (exit code ${shell.code}).`, tail].filter(Boolean).join(' ');
  }
  return result.is_error === true ? reportedError(result) : 'The CLI finished without a structured output.';
}

/** The run's own part of the shell spec: the log and the live reader hang on the stdout hook. */
function shellRun(spec: ClaudeStageSpec, deps: ClaudeRunnerDeps, onStdout: (chunk: string) => void): ShellRun {
  const { cwd, env, launch, timeoutMs, onKill } = spec;
  return {
    cli: 'claude', binary: deps.binary, args: claudeArgs(spec), stdin: spec.prompt,
    cwd, env, launch, timeoutMs, onStdout, ...(onKill ? { onKill } : {}),
  };
}

/** What the CLI's words say of a run that did not give its answer: nothing for a timeout or a cancel, which are not the provider's. */
function failureOf(shell: ShellResult, result: Dict | null, now: number): Partial<ClaudeFailure> {
  if (shell.timedOut || shell.cancelled) return {};
  return claudeFailure({ result, stdout: shell.stdout, stderr: shell.stderr, now }) ?? {};
}

/** What the run comes down to, from the shell's answer and the result line it printed, if any. */
function summarize(shell: ShellResult, result: Dict | null, run: { timeoutMs: number; now: number }): ClaudeStageResult {
  const flags = { timedOut: shell.timedOut, cancelled: shell.cancelled };
  if (!result) {
    return { ok: false, structured: null, costUsd: 0, sessionId: null, denials: [], durationMs: 0, error: failure(shell, null, run.timeoutMs), ...failureOf(shell, null, run.now), ...flags };
  }
  const structured = isDict(result.structured_output) ? result.structured_output : null;
  const ok = result.is_error !== true && structured !== null;
  return {
    ok,
    structured,
    costUsd: num(result.total_cost_usd),
    sessionId: typeof result.session_id === 'string' ? result.session_id : null,
    denials: denialsOf(result),
    durationMs: num(result.duration_ms),
    error: ok ? null : failure(shell, result, run.timeoutMs),
    ...(ok ? {} : failureOf(shell, result, run.now)),
    ...flags,
  };
}

/** Appends to the stage's log when there is one; a log that cannot be written must not stop the stage. */
function appendTo(spec: ClaudeStageSpec, deps: ClaudeRunnerDeps, chunk: string): void {
  if (!spec.logFile || !deps.appendLog) return;
  try {
    deps.appendLog(spec.logFile, chunk);
  } catch {
    // Nothing to do about it here.
  }
}

async function runClaudeStage(spec: ClaudeStageSpec, deps: ClaudeRunnerDeps): Promise<ClaudeStageResult> {
  const live = createResultReader();
  const log = createLogFilter((text) => appendTo(spec, deps, text));
  const shell = await deps.run(shellRun(spec, deps, (chunk) => {
    live.push(chunk);
    log(chunk);
  }));
  const fromStream = createResultReader();
  fromStream.push(shell.stdout);
  return summarize(shell, live.result() || fromStream.result(), { timeoutMs: spec.timeoutMs, now: (deps.now ?? Date.now)() });
}

export { runClaudeStage };
