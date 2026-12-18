// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// gate.ts — the gate of a job: the folder's check command, run in the job's worktree.
//
// The command comes from the folder's settings, never from the branch. The gate fails when the command fails, when the
// branch changed a protected path, or when it changed the scripts of package.json (the branch could otherwise weaken the
// command that judges it).

import { randomUUID } from 'node:crypto';
import type { GateReport } from '../../common/factory/outputs';
import type { ShellResult, ShellRun } from '../shell-run';
import type { createGitOps, FileChange } from './git-ops';

const LOG_TAIL_LINES = 80;
const NO_COMMAND = 'No check command is set for this folder.';
const NOT_STARTED = 'The shell did not run the command.\n';

type GateGitOps = Pick<ReturnType<typeof createGitOps>, 'head' | 'changes' | 'packageChanges'>;

interface GateSpec {
  worktree: string;
  baseRef: string;
  /** The check command, as the user typed it in the folder's settings. */
  command: string;
  timeoutMs: number;
  protectedPaths: string[];
  launch: Exclude<ShellRun['launch'], undefined>;
  env: NodeJS.ProcessEnv;
  /** Hears of the function that stops the command (a person stopped the job). */
  onKill?: NonNullable<ShellRun['onKill']>;
}

interface GateDeps {
  /** runThroughShell. */
  run: (spec: ShellRun) => Promise<ShellResult>;
  gitOps: GateGitOps;
  /** The clock, in ms. */
  now: () => number;
  /** protectedChanges of src/common/factory/escalation.ts. */
  protectedChanges: (changes: FileChange[], globs: string[]) => string[];
}

/** What a command run through the shell printed itself; `started` is false when the shell never got to the command. */
interface OwnRun extends ShellResult {
  started: boolean;
}

/** What follows the line `marker` in `output` (the line left out), or null when no line is the marker. */
function afterMarker(output: string, marker: string): string | null {
  const lines = output.split('\n');
  const at = lines.findIndex((line) => line.trimEnd() === marker);
  return at < 0 ? null : lines.slice(at + 1).join('\n');
}

/**
 * Runs `command` with `sh -c` through the user's shell, and keeps only what the command printed. The shell's startup
 * scripts print before it (a banner can name the machine and its IP addresses), so the command prints a line nobody else
 * knows first, on both streams, and what comes before that line is dropped.
 */
async function runOwnOutput(run: GateDeps['run'], shellRun: Omit<ShellRun, 'cli' | 'binary' | 'args'>, command: string): Promise<OwnRun> {
  const marker = `axiboard-output-${randomUUID()}`;
  const result = await run({ ...shellRun, cli: 'claude', binary: 'sh', args: ['-c', `echo ${marker}; echo ${marker} >&2; ${command}`] });
  const stdout = afterMarker(result.stdout, marker);
  const stderr = afterMarker(result.stderr, marker);
  return { ...result, stdout: stdout ?? '', stderr: stderr ?? '', started: stdout !== null || stderr !== null };
}

/** What the check command printed, and why it ended when it did not end by itself. */
async function runCommand(spec: GateSpec, run: GateDeps['run']): Promise<{ code: number; log: string }> {
  if (spec.command.trim() === '') return { code: 1, log: `${NO_COMMAND}\n` };
  const result = await runOwnOutput(run, {
    cwd: spec.worktree, env: spec.env, timeoutMs: spec.timeoutMs, launch: spec.launch,
    ...(spec.onKill === undefined ? {} : { onKill: spec.onKill }),
  }, spec.command);
  const note = result.timedOut ? `\nThe check command did not end within ${Math.round(spec.timeoutMs / 1000)} s and was stopped.\n` : '';
  if (!result.started) return { code: result.code || 1, log: `${NOT_STARTED}${note}` };
  return { code: result.code, log: `${result.stdout}${result.stderr}${note}` };
}

/** Runs the folder's check command in the worktree and judges the branch: `report` is the verdict, `log` the whole output. */
async function runGate(spec: GateSpec, deps: GateDeps): Promise<{ report: GateReport; log: string }> {
  const started = deps.now();
  const { code, log } = await runCommand(spec, deps.run);
  const seconds = Math.round((deps.now() - started) / 100) / 10;
  const [commit, changes, pkg] = await Promise.all([
    deps.gitOps.head(spec.worktree),
    deps.gitOps.changes(spec.worktree, spec.baseRef),
    deps.gitOps.packageChanges(spec.worktree, spec.baseRef),
  ]);
  const protectedFiles = deps.protectedChanges(changes, spec.protectedPaths);
  const lines = log.trimEnd().split('\n');
  const report: GateReport = {
    pass: code === 0 && protectedFiles.length === 0 && !pkg.scripts,
    exitCode: code,
    seconds,
    commit,
    protected: protectedFiles,
    scriptsChanged: pkg.scripts,
    logTail: lines.slice(-LOG_TAIL_LINES).join('\n'),
  };
  return { report, log };
}

export { runGate, runOwnOutput };
