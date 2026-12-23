// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's merge queue for a paired phone: its state (get-merge-queue), what a person does to it (merge-queue-action),
// the check's output of a rejected commit (read-merge-queue-log), what turning it on would meet (get-merge-queue-setup),
// and turning it on and off (activate-merge-queue, deactivate-merge-queue). Each is the Queue tab's own handler
// (merge-queue/ipc.ts), which checks the project and the action; this file only checks the shape of each parameter. The
// queue goes on only for a repository the set-up lists for the project (switching.ts, pick): any other is refused there.
// The live dashboard is not offered: it is a terminal of the computer.
// Phones hear 'merge-queue-changed' with the project's id and read the state again.

import path from 'path';
import { fieldsOf } from '../common/unknown-values';
import { getHandler } from './ipc-registry';
import { allow, allowEvent } from './remote-api';
import { arrayOf, fields, isBool, isPath, isString, oneOf, optional, type Check } from './remote-checks';

const NOT_RUNNING = { error: 'The merge queue is not running on this computer.' };

const isId = isString(200);
const isQueueAction = fields({ op: oneOf('retry', 'cancel', 'start-fixer', 'pause', 'resume', 'approve'), entryId: optional(isId), entryIds: optional(arrayOf(isId, 1000)) }, ['op']);
const isFixerSwitch = fields({ op: oneOf('auto-fixer'), on: isBool }, ['op', 'on']);
const isAction: Check = action => isQueueAction(action) || isFixerSwitch(action);
/** The repository and how its commits land; both are chosen, never left to a default. */
const isRequest = fields({ repository: isPath, landing: oneOf('direct', 'approve', 'integration') }, ['repository', 'landing']);

/** The tab's state, with the name of the repository's folder in place of its path: a phone has no use for the path. */
async function getMergeQueue(_client: unknown, projectId: string): Promise<Record<string, unknown>> {
  const handler = getHandler('get-merge-queue');
  if (!handler) return NOT_RUNNING;
  const answer = fieldsOf(await handler.fn(null, projectId));
  const repository = answer['repository'];
  return typeof repository === 'string' ? { ...answer, repository: path.basename(repository) } : answer;
}

/** An approval is answered as its check starts (repo-queue.ts): the events tell how the landing goes. */
async function mergeQueueAction(_client: unknown, projectId: string, action: unknown): Promise<unknown> {
  return await getHandler('merge-queue-action')?.fn(null, projectId, action) ?? NOT_RUNNING;
}

allow('get-merge-queue', [isId], { run: getMergeQueue });
allow('merge-queue-action', [isId, isAction], { run: mergeQueueAction });
allow('read-merge-queue-log', [isId, isId]);
allow('get-merge-queue-setup', [isId]);
allow('activate-merge-queue', [isId, isRequest]);
allow('deactivate-merge-queue', [isId]);
allowEvent('merge-queue-changed');
