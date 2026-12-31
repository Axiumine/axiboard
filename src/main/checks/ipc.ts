// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The handlers of the checks without a model (agents-checks-api.d.ts). Every argument comes from a window and is
// checked here.
import path from 'node:path';
import type { BranchReport, FileConflict, FileSession } from '../../common/ipc/agents-checks-api';
import { findingsText } from '../../common/checks/findings-text';
import { messageOf } from '../../common/unknown-values';
import { paste } from '../../../shared/src/chat/answer-keys';
import { plainText } from '../agents/ask-prompt';
import type { IpcMainLike } from '../ipc/handler-types';
import type { CheckBranch } from './branch-check';
import { planOf, proveRed, type ProofContext, type RedProofDeps } from './red-proof';

export interface ChecksDeps {
  check: CheckBranch;
  /** The folder a session works in; null for a shell or a session that is not known. */
  folderOf: (sessionId: string) => string | null;
  proof: RedProofDeps;
  /** Whether the session waits for no one, so that a draft can be typed in it. */
  isReady: (sessionId: string) => boolean;
  type: (sessionId: string, data: string) => void;
  fileSessions: (filePath: string) => FileSession[];
  experience: (sessionId: string) => Record<string, number>;
  conflicts: () => Record<string, FileConflict[]>;
}

function textOf(value: unknown, most = 500): string {
  if (typeof value !== 'string' || !value || value.length > most) throw new Error('This is not a valid request.');
  return value;
}

function folderFor(deps: ChecksDeps, sessionId: unknown): { id: string; folder: string } {
  const id = textOf(sessionId);
  const folder = deps.folderOf(id);
  if (!folder) throw new Error('This session has no folder to check.');
  return { id, folder };
}

async function reportOf(deps: ChecksDeps, sessionId: unknown): Promise<BranchReport> {
  return (await deps.check(folderFor(deps, sessionId).folder)).report;
}

async function draft(deps: ChecksDeps, sessionId: unknown, how: unknown): Promise<{ ok: true; text: string }> {
  if (how !== 'type' && how !== 'draft' && how !== 'copy') throw new Error('This is not a way to insert.');
  const { id } = folderFor(deps, sessionId);
  const text = plainText(findingsText(await reportOf(deps, id))).trim();
  if (!text) throw new Error('No test got weaker.');
  if (how !== 'type') return { ok: true, text };
  if (!deps.isReady(id)) throw new Error('This session is working, waits for your answer or is not running. Try again when it is idle.');
  deps.type(id, paste(text));
  return { ok: true, text };
}

/** One proof at a time: it runs the project's tests twice. */
function redProof(deps: ChecksDeps) {
  let kill: (() => void) | null = null;
  let isRunning = false;
  let isStopped = false;

  async function planFor(sessionId: unknown): Promise<{ plan: ReturnType<typeof planOf>; read: Awaited<ReturnType<CheckBranch>>; context: ProofContext }> {
    const { id, folder } = folderFor(deps, sessionId);
    const [read, context] = await Promise.all([deps.check(folder), deps.proof.context(id)]);
    return { plan: planOf(read, context.launch.shell ?? ''), read, context };
  }

  async function run(sessionId: unknown, command: unknown) {
    if (isRunning) throw new Error('A check is running already.');
    isRunning = true;
    isStopped = false;
    try {
      const { plan, read, context } = await planFor(sessionId);
      const approved = textOf(command, 20_000);
      if (!plan.commands.includes(approved)) throw new Error('The tests of the branch changed since you read the command. Read it again.');
      const onKill = (stop: () => void): void => {
        kill = stop;
        if (isStopped) stop();
      };
      return await proveRed(deps.proof, { read, command: approved, context, onKill });
    } finally {
      isRunning = false;
      kill = null;
    }
  }

  const cancel = (): { ok: true } => {
    isStopped = true;
    kill?.();
    return { ok: true };
  };
  return { prepare: async (sessionId: unknown) => (await planFor(sessionId)).plan, run, cancel };
}

export function registerChecks(ipcMain: Pick<IpcMainLike, 'handle'>, deps: ChecksDeps): void {
  const handle = (channel: string, run: (...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, async (_event: unknown, ...args: unknown[]) => {
      try {
        return await run(...args);
      } catch (err) {
        return { error: messageOf(err) };
      }
    });
  };
  const proof = redProof(deps);
  handle('get-branch-report', (sessionId) => reportOf(deps, sessionId));
  handle('draft-branch-findings', (sessionId, how) => draft(deps, sessionId, how));
  handle('prepare-red-proof', proof.prepare);
  handle('run-red-proof', proof.run);
  handle('cancel-red-proof', proof.cancel);
  handle('get-file-sessions', (filePath) => {
    const file = textOf(filePath, 4000);
    if (!path.isAbsolute(file)) throw new Error('This is not a file.');
    return deps.fileSessions(path.normalize(file));
  });
  handle('get-agent-experience', (sessionId) => deps.experience(textOf(sessionId)));
  handle('get-file-conflicts', () => deps.conflicts());
}
