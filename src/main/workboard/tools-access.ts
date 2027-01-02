// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who may do what on a board, and which board a call is about. A session writes only in its own project, and one of an
// agent that was started read-only writes nothing.
import type { Confirmations } from '../manage/confirmations';
import type { BoardInfo } from '../../../shared/src/workboard/types';
import { fail } from './tools-args';
import type { WorkboardService } from './service';

/** What the tools read of the app, beside the Workboard itself. */
export interface WorkboardHost {
  /** The project a session is in now, or null. */
  projectOf: (sessionId: string) => string | null;
  /** The session's name as the user sees it. */
  nameOf: (sessionId: string) => string;
  isReadOnly: (sessionId: string) => boolean;
  confirmations: () => Pick<Confirmations, 'request'>;
  log: { error(...args: unknown[]): void };
}

/** A call that may go on: which project it is about, and for which session. */
export interface Where {
  service: WorkboardService;
  host: WorkboardHost;
  callerId: string;
  projectId: string;
}

const NO_PROJECT = 'This session is not in a project, so it has no Workboard.';

export function ownProject(host: WorkboardHost, callerId: string): string {
  return host.projectOf(callerId) ?? fail(NO_PROJECT);
}

export function mayWrite({ host, callerId }: Where): void {
  if (host.isReadOnly(callerId)) fail('This session is read-only: it may read the Workboard, not change it.');
}

const isNamed = (given: string) => (board: BoardInfo) => board.id === given || board.name.toLowerCase() === given.toLowerCase();

/** The board an agent named, by its id or name; the first one when it named none. */
export function boardAmong(boards: readonly BoardInfo[], given: unknown): BoardInfo | null {
  if (given === undefined || given === null || given === '') return boards[0] ?? null;
  const found = typeof given === 'string' ? boards.find(isNamed(given)) : undefined;
  const names = boards.map(({ name }) => JSON.stringify(name)).join(', ');
  return found ?? fail(`There is no board ${JSON.stringify(given)} in this project. Its boards: ${names || 'none yet'}.`);
}
