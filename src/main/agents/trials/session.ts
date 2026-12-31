// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the trials run: the coding session of a case, the commands it is checked with, and the closed questions, each
// started as a session of the repository's project would be, on the project's Claude account or the agent's.

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AgentCli } from '../../../../shared/src/agent-profile';
import type { CliRunContext } from '../../app/cli-run-context-types';
import { CliQuestions, programOf, type CliQuestion, type CliQuestionDeps } from '../../reasoning/cli-question';
import type { ShellResult, ShellRun } from '../../shell-run';
import { ANSWER_FILE, forgetArgs, trialAnswer, trialCommand, type TrialSession } from './cli';
import type { Ran } from './checks';

export type TrialLaunch = Pick<CliRunContext, 'launch' | 'env'>;

/** Where a CLI or a command of a trial starts from. */
export interface Place {
  projectId: string;
  folder: string;
  /** The agent's Claude account, used when the project has none. */
  claudeConfigDir: string;
}

export interface TrialMachine extends Pick<CliQuestionDeps, 'newOpencodeId' | 'hideSession' | 'tmpDir' | 'log'> {
  run: (spec: ShellRun) => Promise<ShellResult>;
  launchFor: (cli: AgentCli, place: Place) => Promise<TrialLaunch>;
  platform?: NodeJS.Platform;
}

/** A coding session may take this long. */
const SESSION_MS = 20 * 60_000;
const CLEANUP_MS = 20_000;

const killedBy =
  (signal: AbortSignal) =>
  (kill: () => void): void => {
    if (signal.aborted) kill();
    else signal.addEventListener('abort', kill, { once: true });
  };

export type SessionAsked = Omit<TrialSession, 'sessionId' | 'scratch'>;

/** The answer of one coding session; throws with the CLI's words when it did not run to its end. */
export async function runSession(machine: TrialMachine, asked: SessionAsked, place: Place, signal: AbortSignal): Promise<string> {
  const { run, launchFor, newOpencodeId, hideSession, platform = process.platform } = machine;
  const scratch = `${asked.worktree}.files`;
  await mkdir(scratch, { recursive: true });
  const sessionId = asked.cli === 'opencode' ? newOpencodeId() : '';
  if (sessionId) hideSession(sessionId);
  const command = trialCommand({ ...asked, scratch, sessionId });
  const { launch, env } = await launchFor(asked.cli, place);
  const start = (args: string[], stdin: string, timeoutMs: number): Promise<ShellResult> => run({ cli: asked.cli, ...programOf(asked.cli, args, command, platform), stdin, cwd: asked.worktree, env: { ...env, ...command.env, NO_COLOR: '1' }, launch, timeoutMs, onKill: killedBy(signal) });
  try {
    if (command.file) await writeFile(command.file.path, command.file.text, { mode: 0o600 });
    const result = await start(command.args, command.stdin, SESSION_MS);
    const written = await readFile(path.join(scratch, ANSWER_FILE), 'utf8').catch(() => '');
    const { text, error } = trialAnswer(asked.cli, result, written);
    if (error !== undefined) throw new Error(error);
    return text;
  } finally {
    // The session OpenCode kept is deleted, also when the run was stopped.
    if (sessionId) await run({ cli: asked.cli, ...programOf(asked.cli, forgetArgs(sessionId), command, platform), cwd: scratch, env, launch, timeoutMs: CLEANUP_MS });
    await rm(scratch, { recursive: true, force: true });
  }
}

/** A command the user wrote in a case, as they would type it, in the worktree. */
export async function runCommand(machine: TrialMachine, { command, minutes, worktree }: { command: string; minutes: number; worktree: string }, place: Place, signal: AbortSignal): Promise<Ran> {
  const { launch, env } = await machine.launchFor('claude', place);
  const { code, stdout, stderr, timedOut } = await machine.run({ cli: 'claude', binary: '', args: [], typed: command, cwd: worktree, env, launch, timeoutMs: minutes * 60_000, onKill: killedBy(signal) });
  return { code, output: `${stdout}\n${stderr}`.trim(), timedOut };
}

/** A closed question, with no tool (reasoning/cli-question.ts). */
export function ask(machine: TrialMachine, question: CliQuestion, place: Place, signal: AbortSignal): Promise<string> {
  const { launchFor, run, newOpencodeId, hideSession, tmpDir, log, platform } = machine;
  const questions = new CliQuestions({ contextOf: () => launchFor(question.cli, place), run, newOpencodeId, hideSession, tmpDir, log, ...(platform && { platform }) });
  return questions.ask(question, signal);
}
