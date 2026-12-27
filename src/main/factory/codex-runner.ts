// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// codex-runner.ts: runs one headless Codex stage of the software factory through the user's shell (shell-run.ts), with the
// shape of runClaudeStage: the answer is the JSON text of the model's last message (Codex does not check it against the
// schema: the stage does), the stage's live log keeps the events from the first JSON line, and the thread the run opened is
// announced as soon as it starts, so a restart can resume it. Codex gives tokens and no dollars: the cost is worked out from
// a price list when it has the model, and marked as an estimate.

import path from 'node:path';
import type { ShellResult, ShellRun } from '../shell-run';
import type { AgentErrorKind, AgentStageResult, AgentStageSpec } from './agent-stage';
import { codexArgs } from './codex-args';
import type { CodexContext, GitLayout } from './codex-args';
import { createCodexReader, errorKindOf, rejectionsIn } from './codex-events';
import type { CodexRead, CodexUsage } from './codex-events';
import { createLogFilter, isDict, stderrTail } from './stage-stream';

/** Dollars per million tokens. */
interface Price {
  inputUsd: number;
  cachedInputUsd: number;
  outputUsd: number;
}

interface CodexRunnerDeps {
  run: (spec: ShellRun) => Promise<ShellResult>;
  /** The path or the name of the codex program. */
  binary: string;
  home: string;
  codexHome: string;
  /** The app's data folder, which a builder may not read but for `factory/`; left out, nothing of it is denied. */
  dataDir?: string;
  /** The git folders of a builder's worktree; null when they cannot be read. */
  gitLayoutOf: (worktree: string) => Promise<GitLayout | null>;
  /** The variables of the project in the environment of the run: what the model's commands get besides the core. */
  commandEnvOf: (env: NodeJS.ProcessEnv) => Record<string, string>;
  /** Writes a file, making its folder. */
  writeFile: (file: string, text: string) => void;
  /** The text of a file, or null. */
  readFile: (file: string) => string | null;
  /** Where a path really is (a link followed); the path itself when it cannot be told. */
  realpath: (file: string) => string;
  /** Appends text to a file (the stage's live log). */
  appendLog?: (file: string, text: string) => void;
  /** What a model costs; a model it does not have costs 0 here. */
  prices?: Record<string, Price>;
  now?: () => number;
}

const FAILED_RESULT: Omit<AgentStageResult, 'error' | 'errorKind'> = {
  ok: false,
  structured: null,
  costUsd: 0,
  sessionId: null,
  denials: [],
  durationMs: 0,
  timedOut: false,
  cancelled: false,
  provider: 'codex',
};

/** A run that did not start: what is wrong, in plain words. */
function codexRefused(error: string, errorKind: AgentErrorKind = 'other'): AgentStageResult {
  return { ...FAILED_RESULT, error, errorKind };
}

/** The dollars a turn cost by the price list; null when the list has no price for the model. */
function estimate(model: string, usage: CodexUsage | null, prices: Partial<Record<string, Price>>): number | null {
  const price = prices[model];
  if (price === undefined || usage === null) return null;
  const fresh = Math.max(0, usage.input - usage.cachedInput);
  return (fresh * price.inputUsd + usage.cachedInput * price.cachedInputUsd + usage.output * price.outputUsd) / 1_000_000;
}

/** The files of a run, in the job folder: the schema it is given and the last message it writes. */
function filesOf(spec: AgentStageSpec): { schemaFile: string; lastFile: string } | null {
  const jobDir = spec.addDirs.at(0);
  if (jobDir === undefined) return null;
  const name = spec.logFile === undefined ? 'stage' : path.basename(spec.logFile).replace(/\.log$/, '');
  return { schemaFile: path.join(jobDir, 'schemas', `${name}.json`), lastFile: path.join(jobDir, `${name}.last.txt`) };
}

/** The folders of the codex program as it is started and as it really is (the sandbox starts it again, to read its own files). */
function binaryDirs(deps: CodexRunnerDeps): string[] {
  if (!path.isAbsolute(deps.binary)) return [];
  return [...new Set([path.dirname(deps.binary), path.dirname(deps.realpath(deps.binary))])];
}

/** The answer of the model as an object, or null when its text is not one. */
function answerOf(text: string | null): Record<string, unknown> | null {
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return isDict(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Why a run that is not ok is not, in plain words. */
function failure(shell: ShellResult, read: CodexRead, timeoutMs: number): string {
  if (shell.timedOut) return `Timed out after ${Math.round(timeoutMs / 1000)} seconds.`;
  if (shell.cancelled) return 'Cancelled.';
  if (read.failure !== null) return read.failure;
  if (!read.completed) return [`No result from Codex (exit code ${shell.code}).`, stderrTail(shell.stderr)].filter(Boolean).join(' ');
  return 'Codex finished without a structured answer.';
}

/** The kind of a failure: from the words, and a run that ran out of time is a timeout whatever it said. */
function kindOf(shell: ShellResult, error: string): AgentErrorKind | undefined {
  if (shell.timedOut) return 'timeout';
  return shell.cancelled ? undefined : errorKindOf(error);
}

/** What a run that ended costs: the dollars from the price list (an estimate), or nothing known: then it says so, and the cost is 0 only as a placeholder. */
function costFields(spec: AgentStageSpec, deps: CodexRunnerDeps, read: CodexRead): Pick<AgentStageResult, 'costUsd' | 'costEstimated' | 'costNotMeasured'> {
  const cost = estimate(spec.model, read.usage, deps.prices ?? {});
  return cost === null ? { costUsd: 0, costNotMeasured: true } : { costUsd: cost, costEstimated: true };
}

/** What a run came to, as the CLI and the shell told it. */
interface Ended {
  shell: ShellResult;
  read: CodexRead;
  durationMs: number;
}

/** What the run comes down to, from the shell's answer and the events it printed. */
function summarize(spec: AgentStageSpec, deps: CodexRunnerDeps, { shell, read, durationMs }: Ended): AgentStageResult {
  const structured = answerOf(read.message);
  const ok = !shell.timedOut && !shell.cancelled && read.completed && structured !== null;
  const error = ok ? null : failure(shell, read, spec.timeoutMs);
  const kind = error === null ? undefined : kindOf(shell, error);
  return {
    ok,
    structured: ok ? structured : null,
    sessionId: read.threadId,
    denials: [...new Set([...read.denials, ...rejectionsIn(shell.stderr)])],
    durationMs,
    error,
    timedOut: shell.timedOut,
    cancelled: shell.cancelled,
    provider: 'codex',
    ...costFields(spec, deps, read),
    ...(read.usage === null ? {} : { usage: read.usage }),
    ...(kind === undefined ? {} : { errorKind: kind }),
  };
}

/** Appends to the stage's log when there is one; a log that cannot be written must not stop the stage. */
function appendTo(spec: AgentStageSpec, deps: CodexRunnerDeps, chunk: string): void {
  if (!spec.logFile || !deps.appendLog) return;
  try {
    deps.appendLog(spec.logFile, chunk);
  } catch {
    // Nothing to do about it here.
  }
}

/** What the thread id is announced to: a failure of the listener must not stop the run. */
function announce(spec: AgentStageSpec): ((id: string) => void) | undefined {
  const { onSession } = spec;
  if (onSession === undefined) return undefined;
  return (id) => {
    try {
      onSession(id);
    } catch {
      // The id is also in the result: the engine saves it again when the run ends.
    }
  };
}

/** The shell run of the stage; the stdout hook feeds the reader and the log. */
function shellRun(spec: AgentStageSpec, deps: CodexRunnerDeps, args: string[], onStdout: (chunk: string) => void): ShellRun {
  const { cwd, env, launch, timeoutMs, onKill } = spec;
  return {
    cli: 'codex',
    binary: deps.binary,
    args,
    stdin: spec.prompt,
    cwd,
    env,
    launch,
    timeoutMs,
    onStdout,
    ...(onKill ? { onKill } : {}),
  };
}

/** The arguments of the run, or why it cannot start. */
async function contextOf(spec: AgentStageSpec, deps: CodexRunnerDeps): Promise<CodexContext | string> {
  const files = filesOf(spec);
  if (files === null) return 'Codex needs the job folder, and the stage gave none.';
  const layout = spec.mode === 'builder' ? await deps.gitLayoutOf(spec.cwd) : null;
  if (spec.mode === 'builder' && layout === null) return 'Codex could not read the git folders of the worktree.';
  deps.writeFile(files.schemaFile, spec.jsonSchema);
  // A message of an earlier run is not this one's.
  deps.writeFile(files.lastFile, '');
  return { ...files, binaryDirs: binaryDirs(deps), home: deps.home, codexHome: deps.codexHome, dataDir: deps.dataDir === undefined ? null : deps.realpath(deps.dataDir), commandEnv: deps.commandEnvOf(spec.env), layout };
}

async function runCodexStage(spec: AgentStageSpec, deps: CodexRunnerDeps): Promise<AgentStageResult> {
  const context = await contextOf(spec, deps);
  if (typeof context === 'string') return codexRefused(context);
  const startedAt = (deps.now ?? Date.now)();
  const live = createCodexReader(announce(spec));
  const log = createLogFilter((text) => appendTo(spec, deps, text));
  const shell = await deps.run(
    shellRun(spec, deps, codexArgs(spec, context), (chunk) => {
      live.push(chunk);
      log(chunk);
      spec.onOutput?.(chunk);
    }),
  );
  const fromStream = createCodexReader();
  fromStream.push(shell.stdout);
  const seen = live.result();
  const read = seen.threadId === null && !seen.completed && seen.failure === null ? fromStream.result() : seen;
  const message = read.message ?? deps.readFile(context.lastFile);
  const durationMs = Math.max(0, (deps.now ?? Date.now)() - startedAt);
  return summarize(spec, deps, { shell, read: { ...read, message: message === '' ? null : message }, durationMs });
}

export { codexRefused, runCodexStage };
export type { CodexRunnerDeps, Price };
