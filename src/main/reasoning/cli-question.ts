// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One question to a CLI of the user, out of sight, and its answer: with the
// user's own sign-in, as the prompt improver runs one (prompt-improver-runners.ts),
// and with less still. It starts in an empty folder that goes after, and nothing
// is left in the lists of sessions. What the user said goes in on stdin, never
// on the command line. Nothing the user added to the CLI is loaded: a plugin, a
// hook or an MCP server is code that would see it.
//
//   - Claude Code: no tools, one turn. `--safe-mode` leaves out the user's
//     instructions, plugins, hooks and MCP servers; `--tools` does not reach
//     what a server brings, so that is kept out in every other way there is too.
//   - Codex: the closed profile of the software factory's judges (factory/codex-args.ts):
//     it can read its empty folder and nothing else, with no network and no web.
//     `--ignore-user-config` leaves out the MCP servers and the hooks; what is on
//     by itself is turned off, the apps of the account first, which no profile
//     holds. The user's own AGENTS.md for Codex is still read: no option leaves
//     it out, and the question to the user says so (consent.ts).
//   - OpenCode: every action is denied, in the two places its rules are read
//     from (factory/opencode-args.ts says why), and its configuration is an empty
//     folder. Without one it would read Claude Code's instructions in its place,
//     so these are off too. Its sign-in, in the data folder, is the user's.

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { WorkCli } from '../../../shared/src/settings-work';
import type { CliRunContext } from '../app/cli-run-context-types';
import { failureMessage, LABELS, opencodeCleanupSpec, parseClaude, parseCodex, parseOpencode, type Parsed } from '../prompt-improver-runners';
import type { ShellResult, ShellRun } from '../shell-run';
import { mimeTypeOf } from '../tool-image';
import { opencodeModel } from './opencode-model';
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
  /** PNG or JPEG, for the only CLI that takes one without a file: what a screen shows is never written to the disk. */
  images?: readonly Buffer[];
  /** The session whose account, variables and shell files it runs with; left out, the computer's own. */
  askedFor?: string;
  /** Claude Code reads `system` from a file: for a long one. The other CLIs take it on stdin anyway. */
  systemInFile?: boolean;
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
  platform?: NodeJS.Platform;
}

/** `without`: the variables that must not be there. */
interface Prepared {
  args: string[];
  stdin: string;
  env: Record<string, string>;
  without?: readonly string[];
  sessionId?: string;
}

const ASKED_FOR = 'voice:reasoning';
const WITHIN_SECONDS = 300;
const CLEANUP_MS = 20_000;
const ANSWER = 'answer.txt';
const SCHEMA = 'schema.json';
const SYSTEM = 'system.txt';

/** The message with its pictures, as Claude Code reads one on stdin; the words come after what they are about. */
function withPictures(user: string, images: readonly Buffer[]): string {
  const pictures = images.map((image) => ({ type: 'image', source: { type: 'base64', media_type: mimeTypeOf(image) ?? stopHere('The picture could not be sent.'), data: image.toString('base64') } }));
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content: [...pictures, { type: 'text', text: user }] } })}\n`;
}

async function claude({ model, effort, system, user, images = [], systemInFile }: CliQuestion, folder: string): Promise<Prepared> {
  if (systemInFile) await writeFile(join(folder, SYSTEM), system, { mode: 0o600 });
  const told = systemInFile ? ['--system-prompt-file', join(folder, SYSTEM)] : ['--system-prompt', system];
  // One that reads messages also answers with them: the last has the answer, as the only one does otherwise.
  const format = images.length ? ['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'] : ['--output-format', 'json'];
  return {
    args: ['-p', '--safe-mode', ...format, '--no-session-persistence', '--tools', '', '--strict-mcp-config', '--disallowedTools', 'mcp__*', '--max-turns', '1', ...told, ...(effort ? ['--effort', effort] : []), ...(model ? ['--model', model] : [])],
    stdin: images.length ? withPictures(user, images) : user,
    env: { ENABLE_CLAUDEAI_MCP_SERVERS: 'false' },
  };
}

/** What Codex has by itself, and an answer in words does not need. */
const OFF = ['apps', 'plugins', 'hooks', 'shell_tool', 'multi_agent', 'view_image', 'image_generation'].map((each) => `features.${each}=false`);
const CLOSED = '{":minimal"="read",":workspace_roots"={"."="read"}}';
async function codex({ model, effort, system, user, schema }: CliQuestion, folder: string): Promise<Prepared> {
  if (schema) await writeFile(join(folder, SCHEMA), JSON.stringify(schema));
  const set = (...values: string[]): string[] => values.flatMap((value) => ['-c', value]);
  return {
    args: [
      'exec',
      '--ephemeral',
      '--skip-git-repo-check',
      '--ignore-user-config',
      '-C',
      folder,
      '-o',
      join(folder, ANSWER),
      ...(schema ? ['--output-schema', join(folder, SCHEMA)] : []),
      ...(model ? ['-m', model] : []),
      ...(effort ? set(`model_reasoning_effort=${JSON.stringify(effort)}`) : []),
      ...set('approval_policy="never"', 'web_search="disabled"', 'skills.include_instructions=false', 'shell_environment_policy.inherit="core"', 'default_permissions="reasoning"', `permissions.reasoning.filesystem=${CLOSED}`, 'permissions.reasoning.network.enabled=false', ...OFF),
      '-',
    ],
    stdin: `${system}\n\n${user}`,
    env: { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: 'axiboard_reasoning' },
  };
}

const NOTHING_ALLOWED = JSON.stringify({ permissions: [{ action: '*', resource: '*', effect: 'deny' }], agent: { build: { permission: { '*': 'deny' } } }, snapshot: false });
const OPENCODE_OWN = ['OPENCODE_CONFIG', 'OPENCODE_CONFIG_DIR'];
function opencode({ model, effort, system, user }: CliQuestion, folder: string, sessionId: string): Prepared {
  const named = model && effort ? `${model}#${effort}` : model;
  return {
    args: ['run', '--standalone', '--format', 'json', '--title', 'axiboard reasoning', '--agent', 'build', '--session', sessionId, ...(named ? ['-m', named] : [])],
    stdin: `${system}\n\n${user}`,
    sessionId,
    without: OPENCODE_OWN,
    env: { XDG_CONFIG_HOME: join(folder, 'config'), OPENCODE_CONFIG_CONTENT: NOTHING_ALLOWED, OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_DISABLE_CLAUDE_CODE: '1', OPENCODE_DISABLE_AUTOUPDATE: '1' },
  };
}

/** The program with its variables set by `env`, after every file of the shell: many a .zshrc has an XDG_CONFIG_HOME of its own. Windows has no `env`. */
export function programOf(cli: WorkCli, args: string[], { env, without = [] }: Pick<Prepared, 'env' | 'without'>, platform: NodeJS.Platform): { binary: string; args: string[] } {
  if (platform === 'win32') return { binary: cli, args };
  return { binary: 'env', args: [...without.flatMap((name) => ['-u', name]), ...Object.entries(env).map(([name, value]) => `${name}=${value}`), cli, ...args] };
}

const leftOut = (env: NodeJS.ProcessEnv, names: readonly string[] = []): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(env).filter(([name]) => !names.includes(name)));

export class CliQuestions {
  readonly #deps: CliQuestionDeps;

  constructor(deps: CliQuestionDeps) {
    this.#deps = deps;
  }

  /** The answer, or a ReasoningProblem with a sentence for the user; also when `signal` ends it. */
  async ask(question: CliQuestion, signal: AbortSignal): Promise<string> {
    const { contextOf, tmpDir, platform = process.platform } = this.#deps;
    if (question.images?.length && question.cli !== 'claude') stopHere(`${LABELS[question.cli]} takes a picture only as a file, and this one is never written to the disk.`);
    const isStopped = (): boolean => signal.aborted;
    const folder = await mkdtemp(join(tmpDir, 'axiboard-reasoning-'));
    try {
      const { launch, env } = await contextOf(question.askedFor ?? ASKED_FOR, question.cli);
      const prepared = await this.#prepared(question, folder, env);
      // It took a while: what was stopped meanwhile, or lost its yes, is not even begun.
      if (isStopped()) return stopHere('Cancelled.');
      const run = (args: string[], stdin: string, timeoutMs: number, onKill?: (kill: () => void) => void): Promise<ShellResult> =>
        this.#deps.run({
          cli: question.cli,
          ...programOf(question.cli, args, prepared, platform),
          stdin,
          cwd: folder,
          env: { ...leftOut(env, prepared.without), ...prepared.env, NO_COLOR: '1' },
          launch,
          timeoutMs,
          ...(onKill && { onKill }),
        });
      const result = await run(prepared.args, prepared.stdin, WITHIN_SECONDS * 1000, (kill) => {
        signal.addEventListener('abort', kill, { once: true });
      });
      if (prepared.sessionId) await this.#forget(prepared.sessionId, (args) => run(args, '', CLEANUP_MS));
      if (isStopped() || result.cancelled) return stopHere('Cancelled.');
      return await answerIn(question.cli, result, folder);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  async #prepared(question: CliQuestion, folder: string, env: NodeJS.ProcessEnv): Promise<Prepared> {
    if (question.cli === 'claude') return claude(question, folder);
    if (question.cli === 'codex') return codex(question, folder);
    const id = this.#deps.newOpencodeId();
    this.#deps.hideSession(id);
    return opencode({ ...question, model: question.model || (await opencodeModel(env)) }, folder, id);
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
  const failure = failureMessage(cli, { ...result, timeoutSec: WITHIN_SECONDS, page: 'CLIs & sessions' });
  if (result.timedOut) return stopHere(`${LABELS[cli]} took longer than five minutes, and was stopped.`);
  if (failure) return stopHere(failure);
  const { text, error } = await parsed(cli, result, folder);
  return error === undefined ? text : stopHere(`${LABELS[cli]}: ${error}`);
}
