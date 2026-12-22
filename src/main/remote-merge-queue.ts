// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's merge queue for a paired phone: its state (get-merge-queue), what a person does to it (merge-queue-action)
// and the check's output of a rejected commit (read-merge-queue-log). Each is the Queue tab's own handler
// (merge-queue/ipc.ts), which checks the project and the action; this file only checks the shape of each parameter.
// Turning the queue on and off, the automatic fixer and the live dashboard are not offered: they are the computer's.
// Phones hear 'merge-queue-changed' with the project's id and read the state again.
// An approval is answered before its verification and push end (mergeQueueAction).

import path from 'path';
import { fieldsOf } from '../common/unknown-values';
import { getHandler } from './ipc-registry';
import { allow, allowEvent } from './remote-api';
import { fields, isString, oneOf, optional } from './remote-checks';

const NOT_RUNNING = { error: 'The merge queue is not running on this computer.' };

/** A refusal of an approval comes at once: one that says nothing for this long was taken. */
const APPROVE_ANSWER_MS = 2_000;

const isId = isString(200);
const isAction = fields({ op: oneOf('retry', 'cancel', 'start-fixer', 'pause', 'resume', 'approve'), entryId: optional(isId) }, ['op']);

/** The tab's state, with the name of the repository's folder in place of its path: a phone has no use for the path. */
async function getMergeQueue(_client: unknown, projectId: string): Promise<Record<string, unknown>> {
  const handler = getHandler('get-merge-queue');
  if (!handler) return NOT_RUNNING;
  const answer = fieldsOf(await handler.fn(null, projectId));
  const repository = answer['repository'];
  return typeof repository === 'string' ? { ...answer, repository: path.basename(repository) } : answer;
}

/**
 * The tab's handler does the action. It answers an approval only after the check and the push, which can outlast any
 * call of a phone: the phone gets its answer first, and the events tell how the landing goes.
 */
async function mergeQueueAction(_client: unknown, projectId: string, action: unknown): Promise<unknown> {
  const handler = getHandler('merge-queue-action');
  if (!handler) return NOT_RUNNING;
  const answer = handler.fn(null, projectId, action);
  if (fieldsOf(action)['op'] !== 'approve') return answer;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const taken = new Promise((resolve) => { timer = setTimeout(() => resolve({ ok: true }), APPROVE_ANSWER_MS); });
  try {
    return await Promise.race([answer, taken]);
  } finally {
    clearTimeout(timer);
  }
}

allow('get-merge-queue', [isId], { run: getMergeQueue });
allow('merge-queue-action', [isId, isAction], { run: mergeQueueAction });
allow('read-merge-queue-log', [isId, isId]);
allowEvent('merge-queue-changed');
