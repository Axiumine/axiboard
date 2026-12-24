// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One question to a CLI of the user, out of sight, and its answer: with the
// user's own sign-in, as the prompt improver runs one (prompt-improver-runners.ts),
// and with less still. It has no tools, starts in an empty folder that goes
// after, and nothing is left in the lists of sessions. What the user said goes
// in on stdin, never on the command line.
//
//   - Claude Code: no tools, one turn, none of the user's own instructions.
//   - Codex: the closed profile of the software factory's judges (factory/codex-args.ts):
//     it can read its empty folder and nothing else, with no network and no web.
//   - OpenCode: every action is denied, in the two places its rules are read
//     from (factory/opencode-args.ts says why); its sign-in is the user's.

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { WorkCli } from '../../../shared/src/settings-work';
import type { CliRunContext } from '../app/cli-run-context-types';
import { failureMessage, LABELS, opencodeCleanupSpec, parseClaude, parseCodex, parseOpencode, type Parsed } from '../prompt-improver-runners';
import type { ShellResult, ShellRun } from '../shell-run';
import { stopHere } from './problem';

export interface CliQuestion {
  cli: WorkCli;
  /** '' for the CLI's own. */
  model: string;
  effort: string;
  /** What it is to do: the app's words alone, as they go on the command line. */
  system: string;
  /** With what the user said. */
  user: string;
  /** The JSON schema of the answer, for the CLI that holds its answer to one. */
  schema: object | null;
}

export interface CliQuestionDeps {
  /** How a CLI is started where no session is (app/cli-run-context.ts). */
  contextOf: (sessionId: string, cli: string) => Promise<Pick<CliRunContext, 'launch' | 'env'>>;
  run: (spec: ShellRun) => Promise<ShellResult>;
  newOpencodeId: () => string;
  /** Keeps a session of OpenCode out of the lists until it is deleted. */
  hideSession: (id: string) => void;
  tmpDir: string;
  log: { error(...args: unknown[]): void };
}

interface Prepared { args: string[]; stdin: string; env: Record<string, string>; sessionId?: string }

const ASKED_FOR = 'voice:reasoning';
export const WITHIN_SECONDS = 300;
const CLEANUP_MS = 20_000;
const ANSWER = 'answer.txt';
const SCHEMA = 'schema.json';

function claude({ model, effort, system, user }: CliQuestion): Prepared {
  return {
    args: [
      '-p', '--safe-mode', '--output-format', 'json', '--no-session-persistence', '--tools', '', '--max-turns', '1', '--system-prompt', system,
      ...(effort ? ['--effort', effort] : []), ...(model ? ['--model', model] : []),
    ],
    stdin: user, env: {},
  };
}

const CLOSED = '{":minimal"="read",":workspace_roots"={"."="read"}}';
async function codex({ model, effort, system, user, schema }: CliQuestion, folder: string): Promise<Prepared> {
  if (schema) await writeFile(join(folder, SCHEMA), JSON.stringify(schema));
  const set = (...values: string[]): string[] => values.flatMap(value => ['-c', value]);
  return {
    args: [
      'exec', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config', '-C', folder, '-o', join(folder, ANSWER), ...(schema ? ['--output-schema', join(folder, SCHEMA)] : []),
      ...(model ? ['-m', model] : []), ...(effort ? set(`model_reasoning_effort=${JSON.stringify(effort)}`) : []),
      ...set(
        'approval_policy="never"', 'web_search="disabled"', 'skills.include_instructions=false', 'shell_environment_policy.inherit="core"',
        'default_permissions="reasoning"', `permissions.reasoning.filesystem=${CLOSED}`, 'permissions.reasoning.network.enabled=false',
      ),
      '-',
    ],
    stdin: `${system}\n\n${user}`, env: { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: 'axiboard_reasoning' },
  };
}

const NOTHING_ALLOWED = JSON.stringify({ permissions: [{ action: '*', resource: '*', effect: 'deny' }], agent: { build: { permission: { '*': 'deny' } } }, snapshot: false });
function opencode({ model, effort, system, user }: CliQuestion, sessionId: string): Prepared {
  const named = model && effort ? `${model}#${effort}` : model;
  return {
    args: ['run', '--standalone', '--format', 'json', '--title', 'axiboard reasoning', '--agent', 'build', '--session', sessionId, ...(named ? ['-m', named] : [])],
    stdin: `${system}\n\n${user}`, sessionId,
    env: { OPENCODE_CONFIG_CONTENT: NOTHING_ALLOWED, OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_DISABLE_AUTOUPDATE: '1' },
  };
}

export class CliQuestions {
  readonly #deps: CliQuestionDeps;

  constructor(deps: CliQuestionDeps) {
    this.#deps = deps;
  }

  /** The answer, or a ReasoningProblem with a sentence for the user; also when `signal` ends it. */
  async ask(question: CliQuestion, signal: AbortSignal): Promise<string> {
    const { contextOf, tmpDir } = this.#deps;
    const folder = await mkdtemp(join(tmpDir, 'axiboard-reasoning-'));
    try {
      const { launch, env } = await contextOf(ASKED_FOR, question.cli);
      const prepared = await this.#prepared(question, folder);
      const run = (args: string[], stdin: string, timeoutMs: number, onKill?: (kill: () => void) => void): Promise<ShellResult> => this.#deps.run({
        cli: question.cli, binary: question.cli, args, stdin, cwd: folder, env: { ...env, ...prepared.env, NO_COLOR: '1' }, launch, timeoutMs, ...(onKill && { onKill }),
      });
      const result = await run(prepared.args, prepared.stdin, WITHIN_SECONDS * 1000, (kill) => {
        if (signal.aborted) kill();
        else signal.addEventListener('abort', kill, { once: true });
      });
      if (prepared.sessionId) await this.#forget(prepared.sessionId, args => run(args, '', CLEANUP_MS));
      if (signal.aborted || result.cancelled) return stopHere('Cancelled.');
      return await answerIn(question.cli, result, folder);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  #prepared(question: CliQuestion, folder: string): Prepared | Promise<Prepared> {
    if (question.cli === 'claude') return claude(question);
    if (question.cli === 'codex') return codex(question, folder);
    const id = this.#deps.newOpencodeId();
    this.#deps.hideSession(id);
    return opencode(question, id);
  }

  /** OpenCode keeps the session it was asked in: it is deleted. */
  async #forget(id: string, run: (args: string[]) => Promise<ShellResult>): Promise<void> {
    const { code } = await run(opencodeCleanupSpec(id).args);
    if (code !== 0) this.#deps.log.error('[voice] a session OpenCode was asked in could not be deleted');
  }
}

async function parsed(cli: WorkCli, result: ShellResult, folder: string): Promise<Parsed> {
  if (cli === 'claude') return parseClaude(result);
  if (cli === 'opencode') return parseOpencode(result);
  return parseCodex({ ...result, fileText: await readFile(join(folder, ANSWER), 'utf8').catch(() => '') });
}

async function answerIn(cli: WorkCli, result: ShellResult, folder: string): Promise<string> {
  const failure = failureMessage(cli, { ...result, timeoutSec: WITHIN_SECONDS, page: 'Agents' });
  if (result.timedOut) return stopHere(`${LABELS[cli]} took longer than five minutes, and was stopped.`);
  if (failure) return stopHere(failure);
  const { text, error } = await parsed(cli, result, folder);
  return error === undefined ? text : stopHere(`${LABELS[cli]}: ${error}`);
}
