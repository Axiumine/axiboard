// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The handlers of the checks without a model (agents-checks-api.d.ts). Every argument comes from a window and is
// checked here.
import path from 'node:path';
import type { FileConflict, FileSession, SessionBranchReport } from '../../common/ipc/agents-checks-api';
import { findingsText } from '../../common/checks/findings-text';
import { messageOf } from '../../common/unknown-values';
import { paste } from '../../../shared/src/chat/answer-keys';
import { plainText } from '../agents/ask-prompt';
import type { IpcMainLike } from '../ipc/handler-types';
import type { CheckBranch } from './branch-check';
import type { BranchRead } from './branch-read';
import { planOf, proveRed, type ProofContext, type RedProofDeps } from './red-proof';

export interface ChecksDeps {
  check: CheckBranch;
  /** The folder a session works in; null for a shell or a session that is not known. */
  folderOf: (sessionId: string) => string | null;
  /** The repositories the work of a session in `folder` may be in (repositories.ts). */
  repositoriesOf: (sessionId: string, folder: string) => string[];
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

interface Looked {
  id: string;
  folder: string;
  repository: string;
  repositories: string[];
  read: BranchRead;
}

/** How much a branch says: something to look at first, then anything changed. */
const weight = ({ report, changes }: BranchRead): number => {
  if (report.risks.length || report.weakened.length || report.testFiles.length || report.removedTests.length) return 2;
  return changes.length ? 1 : 0;
};

/** The branch the window asks for; else, of the repositories of the session, the one that has the most to say. */
async function lookAt(deps: ChecksDeps, sessionId: unknown, asked: unknown): Promise<Looked> {
  const { id, folder } = folderFor(deps, sessionId);
  const repositories = deps.repositoriesOf(id, folder);
  if (!repositories.length) throw new Error('This session does not work in a git repository.');
  const wanted = repositories.filter((one) => one === asked);
  const asks = (wanted.length ? wanted : repositories).map(async (repository) => ({ repository, read: await deps.check(repository) }));
  const reads = await Promise.allSettled(asks);
  const found = reads.flatMap((one) => (one.status === 'fulfilled' ? [one.value] : [])).sort((a, b) => weight(b.read) - weight(a.read));
  // With none read, waiting again for the first one throws what went wrong there.
  const [best = await asks[0]] = found;
  if (!best) throw new Error('This session does not work in a git repository.');
  return { id, folder, repositories, ...best };
}

async function reportOf(deps: ChecksDeps, sessionId: unknown, asked: unknown): Promise<SessionBranchReport> {
  const { read, repository, repositories } = await lookAt(deps, sessionId, asked);
  return { ...read.report, repository, repositories };
}

async function draft(deps: ChecksDeps, sessionId: unknown, how: unknown, asked: unknown): Promise<{ ok: true; text: string }> {
  if (how !== 'type' && how !== 'draft' && how !== 'copy') throw new Error('This is not a way to insert.');
  const { id, folder, repository, read } = await lookAt(deps, sessionId, asked);
  const findings = findingsText(read.report);
  // The files are named from the top of their repository, which is not always where the session is.
  const where = repository === folder || !findings ? '' : `In the repository ${repository}:\n`;
  const text = plainText(`${where}${findings}`).trim();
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

  async function planFor(sessionId: unknown, repository: unknown): Promise<{ plan: ReturnType<typeof planOf>; read: BranchRead; context: ProofContext }> {
    const { id, read } = await lookAt(deps, sessionId, repository);
    const context = await deps.proof.context(id);
    return { plan: planOf(read, context.launch.shell ?? ''), read, context };
  }

  async function run(sessionId: unknown, command: unknown, repository: unknown) {
    if (isRunning) throw new Error('A check is running already.');
    isRunning = true;
    isStopped = false;
    try {
      const { plan, read, context } = await planFor(sessionId, repository);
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
  return { prepare: async (sessionId: unknown, repository: unknown) => (await planFor(sessionId, repository)).plan, run, cancel };
}

/** Answers how to stop the proof that runs, for when the app quits. */
export function registerChecks(ipcMain: Pick<IpcMainLike, 'handle'>, deps: ChecksDeps): () => void {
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
  handle('get-branch-report', (sessionId, repository) => reportOf(deps, sessionId, repository));
  handle('draft-branch-findings', (sessionId, how, repository) => draft(deps, sessionId, how, repository));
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
  return () => {
    proof.cancel();
  };
}
