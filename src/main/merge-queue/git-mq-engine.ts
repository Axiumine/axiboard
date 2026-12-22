// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue done by git-mq (https://github.com/stefanpenner/git-mq), at the commit of GIT_MQ_REV. Nothing
// outside src/main/merge-queue knows its commands or its words.

import fs from 'fs';
import path from 'path';
import { fieldsOf, isList } from '../../common/unknown-values';
import { runGit } from '../factory/git-run';
import { QueueError, queueUnsupportedReason } from './engine';
import type { Claim, ClaimRequest, QueueEngine, SubmitRequest } from './engine';
import { readCard, readTail } from './git-mq-card';
import { refusal } from './git-mq-errors';
import { textOf, textsOf, timeOf } from './git-mq-fields';
import { createRunner } from './git-mq-program';
import type { ProgramRequest, RunProgram } from './git-mq-program';
import { readDrain, readEntry, readEvents, readStatus, readSubmission } from './git-mq-read';
import { commitOf, mergeTarget, requireClean } from './worktree-git';
import type { RunGit } from './worktree-git';

const TIMEOUT_MS = 60_000;
/** A drain runs the checks, with a bisection when they fail. */
const DRAIN_TIMEOUT_MS = 2 * 60 * 60_000;

type Ask = (folder: string, args: string[], request?: Partial<ProgramRequest>) => Promise<unknown>;

function parse(text: string): unknown {
  try { return JSON.parse(text); } catch { return undefined; }
}

/** The answer of a command. Some refusals are JSON with a `status` and exit 1: those are answers too. */
function asker(run: RunProgram): Ask {
  return async (folder, args, request = {}) => {
    const { stdout, stderr, code } = await run([...args, '--json'], { cwd: folder, timeoutMs: TIMEOUT_MS, ...request });
    const answer = parse(stdout);
    if (code === 0 && answer !== undefined) return answer;
    if (textOf(fieldsOf(answer).status)) return answer;
    if (code === 0) throw new QueueError('failed', 'The merge queue gave an answer the app cannot read.');
    throw refusal(stderr, code);
  };
}

/** `value`, or an error when the answer lacked what makes it one. */
function read<T>(value: T | null): T {
  if (value === null) throw new QueueError('failed', 'The merge queue gave an answer the app cannot read.');
  return value;
}

/** A conflict the program reports in place of queueing the commit. */
function refuseConflict(answer: unknown): unknown {
  const { status, conflicted_files: files } = fieldsOf(answer);
  if (status === 'preflight_conflict') {
    throw new QueueError('preflight-conflict', 'This commit conflicts with the target branch. Update the worktree from it first.', textsOf(files));
  }
  return answer;
}

/** `--flag value` for each value there is. */
function flags(values: [string, string | number | undefined][]): string[] {
  return values.flatMap(([flag, value]) => (value === undefined || value === '' ? [] : [flag, String(value)]));
}

/** A name or id as an argument: never read as an option. */
function operand(value: string): string {
  if (!value || value.startsWith('-')) throw new QueueError('refused', `Not a name of the queue: "${value}".`);
  return value;
}

const submitArgs = ({ session, owner, replaces, priority, after = [] }: SubmitRequest): string[] => [
  'submit', '--session', operand(session), '--owner', operand(owner),
  ...flags([['--replaces', replaces], ['--priority', priority]]),
  ...after.flatMap(id => ['--after', operand(id)]),
];

interface Inspection {
  commonDir: string | null;
  /** The target branch has its .mq.toml. */
  configured: boolean;
  /** The .mq.toml of the main checkout, which a drain is given when the target branch has none. */
  configFile: string | null;
  remote: string | null;
  branch: string | null;
}

/**
 * What the program knows of the repository. An .mq.toml that is not committed is only in the main checkout, so the
 * target and the remote are asked there.
 */
async function inspect(ask: Ask, folder: string): Promise<Inspection> {
  const doctor = async (where: string) => fieldsOf(await ask(where, ['doctor']));
  const here = await doctor(folder);
  const commonDir = textOf(here.common_dir);
  const main = commonDir && path.basename(commonDir) === '.git' ? path.dirname(commonDir) : null;
  const answer = main && main !== folder && fs.existsSync(main) ? await doctor(main) : here;
  const configured = answer.trusted_config_on_target === true;
  const local = main ? path.join(main, '.mq.toml') : null;
  return {
    commonDir, configured, configFile: !configured && local && fs.existsSync(local) ? local : null,
    remote: textOf(answer.remote), branch: textOf(answer.target_branch),
  };
}

/** Without .mq.toml the program lands with no check at all: nothing that can land starts then. */
async function requireConfig(ask: Ask, folder: string): Promise<string | null> {
  const { configured, configFile } = await inspect(ask, folder);
  if (configured || configFile) return configFile;
  throw new QueueError('not-configured', 'The merge queue is not set up: this repository has no .mq.toml.');
}

async function claim(ask: Ask, folder: string, { entryId, owner, session, ttlSeconds }: ClaimRequest): Promise<Claim | null> {
  const which = entryId === undefined ? ['--next'] : [operand(entryId)];
  const answer = fieldsOf(await ask(folder, ['claim', ...which, ...flags([['--owner', owner], ['--session', session], ['--ttl', ttlSeconds]])]));
  if (answer.status === 'none_available') return null;
  const lease = fieldsOf(answer.lease);
  if (answer.status !== 'claimed') {
    const holder = textOf(lease.owner);
    throw new QueueError('claimed', holder ? `This failure is with ${holder}.` : 'This failure is with whoever submitted it.');
  }
  return { entryId: read(textOf(lease.item_id)), expiresAt: timeOf(lease.expires_at), card: readCard(answer.failure) };
}

type Methods<K extends keyof QueueEngine> = Pick<QueueEngine, K>;

function entryMethods(ask: Ask, git: RunGit): Methods<'status' | 'submit' | 'claim' | 'cancel' | 'retry' | 'failures'> {
  const status = async (folder: string) => readStatus(await ask(folder, ['status']));
  return {
    status,
    async submit(folder, request) {
      await requireConfig(ask, folder);
      await requireClean(git, folder);
      const head = await commitOf(git, folder, 'HEAD');
      // The program would queue a landed commit again, and run the checks for nothing.
      if ((await status(folder)).entries.some(entry => entry.commit === head && entry.state === 'landed')) {
        throw new QueueError('refused', 'This commit has landed already.');
      }
      return read(readSubmission(refuseConflict(await ask(folder, submitArgs(request)))));
    },
    claim: (folder, request) => claim(ask, folder, request),
    async cancel(folder, entryId) {
      const answer = await ask(folder, ['cancel', operand(entryId)]);
      return { entry: read(readEntry(answer)), cancelledToo: textsOf(fieldsOf(answer).cascaded) };
    },
    async retry(folder, entryId) {
      await requireConfig(ask, folder);
      // The program would queue a landed entry again.
      const found = (await status(folder)).entries.find(entry => entry.id === entryId);
      if (found && found.state !== 'rejected') throw new QueueError('refused', 'Only a rejected entry can be retried.');
      return read(readEntry(await ask(folder, ['retry', operand(entryId)])));
    },
    async failures(folder, { entryId, all } = {}) {
      const answer = await ask(folder, ['failures', ...flags([['--id', entryId]]), ...(all ? ['--all'] : [])]);
      return (isList(answer) ? answer : [answer]).map(readCard).filter(card => card !== null);
    },
  };
}

function syncMethod(ask: Ask, git: RunGit): Methods<'sync'> {
  return {
    // The program's own sync rebases, and gives up on a conflict.
    async sync(folder) {
      const { remote, branch } = await inspect(ask, folder);
      return mergeTarget(git, folder, remote, read(branch));
    },
  };
}

function queueMethods(ask: Ask): Methods<'pause' | 'resume' | 'drain' | 'events'> {
  const toggle = (command: string) => async (folder: string) => ({ paused: fieldsOf(await ask(folder, [command])).paused === true });
  return {
    pause: toggle('pause'),
    resume: toggle('resume'),
    async drain(folder, { push, signal, timeoutMs } = {}) {
      const config = await requireConfig(ask, folder);
      const args = ['drain', '--once', ...(push ? ['--push'] : []), ...flags([['--config', config ?? undefined]])];
      return readDrain(await ask(folder, args, { ...(signal ? { signal } : {}), timeoutMs: timeoutMs ?? DRAIN_TIMEOUT_MS }));
    },
    async events(folder) {
      const { commonDir } = await inspect(ask, folder);
      return commonDir ? readEvents(readTail(path.join(commonDir, 'mq', 'events.jsonl'))) : [];
    },
  };
}

/** Every operation says first that the computer cannot run the queue, when it cannot. */
function guarded(engine: QueueEngine, platform: string): QueueEngine {
  const reason = queueUnsupportedReason(platform);
  if (!reason) return engine;
  const refuse = () => Promise.reject(new QueueError('unsupported', reason));
  const operations = Object.entries<unknown>({ ...engine }).map(([name, value]) => [name, typeof value === 'function' ? refuse : value]);
  const refused: unknown = Object.fromEntries(operations);
  return refused as QueueEngine;
}

export function createGitMqEngine(
  { run = createRunner(), git = runGit, platform = process.platform }: { run?: RunProgram; git?: RunGit; platform?: string } = {},
): QueueEngine {
  const ask = asker(run);
  const watched = ['mq/state.json', 'mq/events.jsonl', 'mq/paused'];
  return guarded({ watched, ...entryMethods(ask, git), ...syncMethod(ask, git), ...queueMethods(ask) }, platform);
}
