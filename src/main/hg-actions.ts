// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-actions.ts — the mutating operations of the History tab on a Mercurial repository: git's action ids and
// params (git-actions.ts), and git's dispatcher (git-graph-service.ts): one action per repository at a time,
// with a time limit and a cancel. An id that is not in the table never starts a process.

import { fieldsOf, messageOf } from '../common/unknown-values';
import type { Params } from './hg-actions-args';
import type { HgAction } from './hg-actions-repo';
import { BRANCH_ACTIONS } from './hg-actions-branches';
import { COMBINE_ACTIONS } from './hg-actions-combine';
import { CONFIG_ACTIONS } from './hg-actions-config';
import { FILE_ACTIONS } from './hg-actions-files';
import { NETWORK_ACTIONS } from './hg-actions-network';
import { RESET_ACTIONS } from './hg-actions-reset';
import { SHELVE_ACTIONS } from './hg-actions-shelve';
import { TAG_ACTIONS } from './hg-actions-tags';
import { cancelRunning } from './cancel-running';

const ACTIONS: Readonly<Record<string, HgAction>> = {
  ...BRANCH_ACTIONS,
  ...COMBINE_ACTIONS,
  ...CONFIG_ACTIONS,
  ...FILE_ACTIONS,
  ...NETWORK_ACTIONS,
  ...RESET_ACTIONS,
  ...SHELVE_ACTIONS,
  ...TAG_ACTIONS,
};

const DEFAULT_ACTION_TIMEOUT_MS = 30_000;
const NETWORK_ACTION_TIMEOUT_MS = 120_000;
const COMMIT_ACTION_TIMEOUT_MS = 10 * 60_000;
const NETWORK_ACTION_IDS = new Set(['fetchRemote', 'fetchAllRemotes', 'fetchIntoLocalBranch', 'pullBranch', 'pullCurrentBranch', 'pushBranch']);

export interface HgActionOptions {
  onProgress?: (text: string) => void;
  /** A time limit in place of the action's own, in ms. */
  timeoutMs?: number;
}

/** What an action answers: `ok` with what it did, or `error`. */
export type HgActionResult = { ok: true; [key: string]: unknown } | { error: string };

interface Running {
  actionId: string;
  controller: AbortController;
  cancelled: boolean;
  timedOut: boolean;
}

const inFlight = new Map<string, Running>(); // folder -> the running action

function timeoutOf(actionId: string): number {
  if (actionId === 'commitStaged') return COMMIT_ACTION_TIMEOUT_MS;
  return NETWORK_ACTION_IDS.has(actionId) ? NETWORK_ACTION_TIMEOUT_MS : DEFAULT_ACTION_TIMEOUT_MS;
}

/** The words of a failure, without the password of a remote's address. */
function failureOf(err: unknown, running: Running): string {
  // A push of the branch, or one that another action was making (a tag's).
  const push = running.actionId === 'pushBranch' || fieldsOf(err)['ofPush'] === true;
  const what = push ? 'The push' : `git-graph: "${running.actionId}"`;
  // Stopping hg does not take back what a push sent.
  const sent = push ? '. What was already sent may have arrived: look at the remote before pushing again.' : '';
  if (running.timedOut) return `${what} timed out${sent}`;
  if (running.cancelled) return `${what} was cancelled${sent}`;
  return messageOf(err).replace(/(\/\/[^/@\s:]+):[^/\s]+@/g, '$1:***@');
}

export async function runHgAction(dir: string, actionId: string, params?: Params, options: HgActionOptions = {}): Promise<HgActionResult> {
  const action = Object.hasOwn(ACTIONS, actionId) ? ACTIONS[actionId] : undefined;
  if (!action) return { error: `Unknown git graph action: ${actionId}` };
  if (inFlight.has(dir)) return { error: 'An operation is already running for this repository' };

  const running: Running = { actionId, controller: new AbortController(), cancelled: false, timedOut: false };
  inFlight.set(dir, running);
  const timer = setTimeout(
    () => {
      running.timedOut = true;
      running.controller.abort();
    },
    options.timeoutMs ?? timeoutOf(actionId),
  );
  try {
    const ctx = { dir, signal: running.controller.signal, onProgress: options.onProgress };
    return { ok: true, ...(await action(ctx, params ?? {})) };
  } catch (err) {
    return { error: failureOf(err, running) };
  } finally {
    clearTimeout(timer);
    inFlight.delete(dir);
  }
}

export function cancelHgAction(dir: string, actionId?: string) {
  return cancelRunning(inFlight, dir, actionId);
}
