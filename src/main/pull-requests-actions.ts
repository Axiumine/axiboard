// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests view's actions: which gh command each one is, and what it says once done.

import type { ActionArgs, ActionParams, ParsedRemote } from './pull-requests-types';

export const MERGE_METHODS: string[] = ['merge', 'squash', 'rebase'];
export const ACTIONS: string[] = ['merge', 'draft', 'ready', 'close', 'reopen'];

export function validNumber(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 1e9 ? n : null;
}

/** -R's value: OWNER/REPO on github.com, HOST/OWNER/REPO elsewhere. */
export function repoArg(target: ParsedRemote): string {
  return target.host === 'github.com' ? `${target.owner}/${target.repo}` : `${target.host}/${target.owner}/${target.repo}`;
}

const shown = (value: unknown): string => String(value);

/** The actions that only change the pull request's state. */
function stateArgs(action: unknown, n: string, repo: string[]): string[] | null {
  if (action === 'draft') return ['pr', 'ready', n, ...repo, '--undo'];
  if (action === 'ready') return ['pr', 'ready', n, ...repo];
  if (action === 'close' || action === 'reopen') return ['pr', action, n, ...repo];
  return null;
}

function mergeArgs(n: string, repo: string[], { method, deleteBranch, headOid }: ActionParams): ActionArgs {
  if (!MERGE_METHODS.some((known) => known === method)) return { error: `Unknown merge method: ${shown(method)}` };
  if (headOid !== null && headOid !== undefined && !/^[0-9a-f]{40}$/.test(shown(headOid))) return { error: 'Not a commit hash' };
  const args: string[] = ['pr', 'merge', n, ...repo, `--${shown(method)}`];
  if (deleteBranch === true) args.push('--delete-branch');
  if (headOid) args.push('--match-head-commit', shown(headOid));
  return { args };
}

/** gh's arguments for an action, or { error } when anything in it is not allowed. */
export function actionArgs(target: ParsedRemote, params: ActionParams = {}): ActionArgs {
  const { number, action } = params;
  const n = validNumber(number);
  if (!n) return { error: 'Not a pull request number' };
  if (!ACTIONS.some((known) => known === action)) return { error: `Unknown pull request action: ${shown(action)}` };
  const repo = ['-R', repoArg(target)];
  const args = stateArgs(action, String(n), repo);
  return args ? { args } : mergeArgs(String(n), repo, params);
}

export function doneMessage(action: unknown, n: number | null, ghText: string): string {
  // Without a terminal gh says little; when it does say something worth
  // reading (a merge queue, auto-merge) that is what the user sees.
  if (/queue|auto-merge|automatically/i.test(ghText)) return ghText;
  const number = String(n);
  if (action === 'merge') return `Merged pull request #${number}.`;
  if (action === 'draft') return `Pull request #${number} is a draft now.`;
  if (action === 'ready') return `Pull request #${number} is ready for review.`;
  if (action === 'reopen') return `Reopened pull request #${number}.`;
  return `Closed pull request #${number}.`;
}
