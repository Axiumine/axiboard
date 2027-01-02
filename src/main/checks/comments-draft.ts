// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments on a diff on their way to a session: the sessions they can go to, and the message, given back or put in
// the prompt of one as a draft. Never sent (app/draft-into.ts).
import path from 'node:path';
import type { DiffCommentSession, DiffCommentsDraft } from '../../common/ipc/diff-comments-api';
import { messageOf } from '../../common/unknown-values';
import { mustBePut, type DraftInto } from '../draft-put';
import type { IpcMainLike } from '../ipc/handler-types';
import { commentsText, readComments } from './comments-text';
import { repositoryRootOf } from './repositories';

/** A running session, as it is now. */
export interface RunningForComments {
  sessionId: string;
  title: string;
  /** 'terminal' for a shell. */
  cli: string;
  projectId: string | null;
  folder: string | null;
  isBusy: boolean;
  isWaiting: boolean;
  /** When it was last used. */
  at: number;
}

export interface DiffCommentsDeps {
  sessions: () => RunningForComments[];
  draft: DraftInto;
  randomId: () => string;
}

const ENVELOPE_LENGTH = 6;
const NOT_THERE = 'This session is not running any more. Choose another one, or copy the comments.';

function idOf(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 4096) throw new Error('This is not a valid request.');
  return value;
}

const isInside = (folder: string, around: string): boolean => folder.startsWith(`${around}${path.sep}`);

/** Whether a session in `folder` works in this repository, and not in a worktree that is inside it. */
function isIn(folder: string, repo: string): boolean {
  if (folder !== repo && !isInside(folder, repo)) return false;
  return !isInside(repositoryRootOf(folder) ?? '', repo);
}

function stateOf({ isWaiting, isBusy }: RunningForComments): DiffCommentSession['state'] {
  if (isWaiting) return 'waiting';
  return isBusy ? 'working' : 'idle';
}

/** Those of the project, the ones in the repository first, then the last used. */
function offered(deps: DiffCommentsDeps, projectId: unknown, repo: unknown): DiffCommentSession[] {
  const [project, repository] = [idOf(projectId), idOf(repo)];
  return deps
    .sessions()
    .filter((one) => one.projectId === project && one.cli !== 'terminal')
    .map((one) => ({ one, isHere: one.folder !== null && isIn(one.folder, repository) }))
    .sort((a, b) => Number(b.isHere) - Number(a.isHere) || b.one.at - a.one.at)
    .map(({ one, isHere }) => ({ sessionId: one.sessionId, title: one.title, cli: one.cli, isHere, state: stateOf(one), at: one.at }));
}

function runningOf(deps: DiffCommentsDeps, sessionId: unknown): RunningForComments | undefined {
  const id = sessionId === null ? null : idOf(sessionId);
  return deps.sessions().find((one) => one.sessionId === id && one.cli !== 'terminal');
}

async function draft(deps: DiffCommentsDeps, sessionId: unknown, how: unknown, request: unknown): Promise<DiffCommentsDraft> {
  if (how !== 'type' && how !== 'draft' && how !== 'copy') throw new Error('This is not a way to insert.');
  const asked = readComments(request);
  const session = runningOf(deps, sessionId);
  const text = commentsText(asked, session?.folder ?? null, () => deps.randomId().slice(0, ENVELOPE_LENGTH));
  if (how === 'copy') return { ok: true, text, isAdded: false };
  if (!session) throw new Error(NOT_THERE);
  if (how === 'draft') return { ok: true, text, isAdded: false };
  if (session.cli === 'opencode') throw new Error('With OpenCode the comments go in its Chat, or can be copied.');
  return { ok: true, text, isAdded: mustBePut(await deps.draft(session.sessionId, text)) === 'added' };
}

export function registerDiffComments(ipcMain: Pick<IpcMainLike, 'handle'>, deps: DiffCommentsDeps): void {
  const handle = (channel: string, run: (...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, async (_event: unknown, ...args: unknown[]) => {
      try {
        return await run(...args);
      } catch (err) {
        return { error: messageOf(err) };
      }
    });
  };
  handle('get-diff-comment-sessions', (projectId, repo) => offered(deps, projectId, repo));
  handle('draft-diff-comments', (sessionId, how, request) => draft(deps, sessionId, how, request));
}
