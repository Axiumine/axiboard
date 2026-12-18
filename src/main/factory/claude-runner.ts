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

interface ClaudeRunnerDeps {
  run: (spec: ShellRun) => Promise<ShellResult>;
  /** The path or the name of the claude program. */
  binary: string;
  /** Appends text to a file (the stage's live log). */
  appendLog?: (file: string, text: string) => void;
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
}

type Dict = Record<string, unknown>;

const STDERR_LINES = 5;
const STDERR_CHARS = 500;

const isDict = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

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

/** True for a line that is a JSON object: the CLI's stream-json lines, and not a banner a login shell printed first. */
function isJsonObject(line: string): boolean {
  try {
    return isDict(JSON.parse(line));
  } catch {
    return false;
  }
}

/**
 * What of the stdout goes into the stage's log: the login shell's startup files may print a banner before claude starts, so
 * the log begins at the first line that is a JSON object and everything before it is dropped. Chunks come in pieces of any
 * size: the unfinished last line waits for the rest of it, and a tail that is already a whole object starts the log.
 */
function createLogFilter(write: (text: string) => void): (chunk: string) => void {
  let pending = '';
  let started = false;
  return (chunk) => {
    if (started) {
      write(chunk);
      return;
    }
    const text = pending + chunk;
    let from = 0;
    for (let end = text.indexOf('\n'); end !== -1 && !started; end = text.indexOf('\n', from)) {
      if (isJsonObject(text.slice(from, end))) started = true;
      else from = end + 1;
    }
    started = started || isJsonObject(text.slice(from));
    pending = started ? '' : text.slice(from);
    if (started) write(text.slice(from));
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

/** The end of what the CLI wrote on stderr, to say why there is no result. */
function stderrTail(stderr: string): string {
  const lines = stderr.split('\n').map((line) => line.trim()).filter(Boolean);
  return lines.slice(-STDERR_LINES).join(' ').slice(-STDERR_CHARS);
}

/** What the CLI said when it reported an error: its subtype and its text. */
function reportedError(result: Dict): string {
  const subtype = typeof result.subtype === 'string' && result.subtype !== 'success' ? result.subtype : '';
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

/** What the run comes down to, from the shell's answer and the result line it printed, if any. */
function summarize(shell: ShellResult, result: Dict | null, timeoutMs: number): ClaudeStageResult {
  const flags = { timedOut: shell.timedOut, cancelled: shell.cancelled };
  if (!result) {
    return { ok: false, structured: null, costUsd: 0, sessionId: null, denials: [], durationMs: 0, error: failure(shell, null, timeoutMs), ...flags };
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
    error: ok ? null : failure(shell, result, timeoutMs),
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
  return summarize(shell, live.result() || fromStream.result(), spec.timeoutMs);
}

export { runClaudeStage };
