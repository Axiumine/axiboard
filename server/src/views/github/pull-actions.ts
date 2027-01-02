// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done to a pull request from its row or its page: merge, draft, ready, close, reopen and change base, each
// asked first in the phone app's words.
import type { RepoRef } from '@axiboard/shared/issues-model';
import { ACTION_COPY, mergeBlock, mergeWarnings, METHOD_LABELS, menuActions, webUrl, type ConfirmAction } from '@axiboard/shared/pulls-list-model';
import { baseChoices } from '@axiboard/shared/pulls-detail-model';
import type { MergeMethod, PullRequest, PullRequestRepo } from '@axiboard/shared/remote/dto-review';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { sendBackEntries } from '../away/send-back';
import { landingAllowed } from '../landing/guard';
import { messageOf } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { menu } from '../forges/dialogs';
import type { Change } from '../forges/hooks';
import { withRemote } from '../forges/repo';
import { answered } from '../forges/text';
import { editPull, runPullAction } from './pulls-data';

/** Everything a change to a pull request needs. */
export interface PullContext {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly copy: (text: string) => boolean;
  readonly change: Change;
  readonly ref: RepoRef;
  readonly repo: PullRequestRepo | undefined;
}

async function pickMethod({ dialogs, repo }: PullContext): Promise<MergeMethod | null> {
  const methods = repo?.mergeMethods ?? [];
  const choices = methods.map((method) => ({ id: method, title: METHOD_LABELS[method] }));
  const initial = repo?.defaultMethod ?? methods[0];
  const chosen = await dialogs.pick({ title: 'Merge method', choices, ...(initial ? { initial } : {}) });
  return methods.find((method) => method === chosen) ?? null;
}

/** Whether the branch goes too: asked only when it can, with the repository's habit first. null when left. */
async function pickBranchFate({ dialogs, repo }: PullContext, pr: PullRequest): Promise<boolean | null> {
  if (pr.crossRepository) return false;
  const keep = { id: 'keep', title: plainText(`Keep the branch ${pr.head}`) };
  const remove = { id: 'delete', title: plainText(`Delete the branch ${pr.head}`), detail: 'On GitHub only: the branch on the computer, and any worktree on it, stay.' };
  const habit = repo?.deleteBranchOnMerge ? 'delete' : 'keep';
  const chosen = await dialogs.pick({ title: 'After merging', choices: [keep, remove], initial: habit });
  return chosen === null ? null : chosen === 'delete';
}

/** The commit to merge, where a review the project asks before landing allows it; null when it does not. */
const reviewedHead = ({ link, dialogs, ref }: PullContext, { number, headOid }: PullRequest): Promise<string | null> =>
  landingAllowed({ link, dialogs }, { projectId: ref.projectId, folder: ref.folder, commit: headOid }, async () => {
    const answer = await link.request('get-pull-request-checks', ref.projectId, ref.folder, withRemote(ref, { number }));
    return answer.headOid;
  });

export async function mergePull(context: PullContext, pr: PullRequest): Promise<void> {
  const { dialogs, change, link, ref } = context;
  const block = mergeBlock(pr, context.repo);
  if (block) {
    dialogs.notice(`Merge is off: ${block}`, 'error');
    return;
  }
  const method = await pickMethod(context);
  if (method === null) return;
  const deleteBranch = await pickBranchFate(context, pr);
  if (deleteBranch === null) return;
  const removed = deleteBranch ? `, then delete ${pr.head} on GitHub` : '';
  const text = plainText([`${METHOD_LABELS[method]} into ${pr.base}${removed}.`, ...mergeWarnings(pr)].join('\n'));
  if (!(await dialogs.confirm({ title: `Merge #${pr.number}?`, text, yes: 'Merge', danger: true }))) return;
  const headOid = await reviewedHead(context, pr);
  if (headOid === null) return;
  const params = { number: pr.number, action: 'merge' as const, method, deleteBranch, headOid };
  await change.send(() => runPullAction(link, ref, params), `Merged pull request #${pr.number}.`, 'GitHub did not merge it.');
}

export async function changeState({ dialogs, change, link, ref }: PullContext, pr: PullRequest, action: ConfirmAction): Promise<void> {
  const copy = ACTION_COPY[action];
  const text = plainText(`#${pr.number} ${pr.title}\n${pr.head} → ${pr.base}\n\n${copy.text}`);
  if (!(await dialogs.confirm({ title: copy.title, text, yes: copy.confirm, danger: !!copy.destructive }))) return;
  await change.send(() => runPullAction(link, ref, { number: pr.number, action }), `${copy.title}: done.`, 'GitHub did not do it.');
}

export async function readBranches({ link, ref }: PullContext, query: string) {
  return answered(await link.request('get-pull-request-branches', ref.projectId, ref.folder, withRemote(ref, query ? { query } : {})), 'The branches could not be read.');
}

async function branchesOf(context: PullContext, query: string, pr: PullRequest): Promise<string[] | null> {
  try {
    return baseChoices(await readBranches(context, query), pr);
  } catch (error) {
    context.dialogs.notice(messageOf(error), 'error');
    return null;
  }
}

export async function changeBase(context: PullContext, pr: PullRequest): Promise<void> {
  const { dialogs, change, link, ref } = context;
  if (!pr.id) {
    dialogs.notice('Your GitHub account cannot change this pull request.', 'error');
    return;
  }
  if (!change.ready()) return;
  const query = await dialogs.prompt({ title: `Change base of #${pr.number}`, label: 'Find a branch', verb: 'find' });
  if (query === null) return;
  const names = await branchesOf(context, query.trim(), pr);
  if (!names) return;
  const chosen = await dialogs.pick({ title: 'New base branch', choices: names.map((name) => ({ id: name, title: name })) });
  if (chosen === null) return;
  const text = 'Some commits from the old base branch may be removed from the timeline, and old review comments may become outdated.';
  if (!(await dialogs.confirm({ title: `Change the base to ${chosen}?`, text, yes: 'Change base', danger: true }))) return;
  const id = pr.id;
  await change.send(() => editPull(link, ref, { kind: 'base', pullRequestId: id, base: chosen }), `The base is ${chosen} now.`, 'GitHub did not change the base.');
}

/** The page on GitHub: its address is copied, as a terminal has no browser of its own. */
export function copyAddress({ copy, dialogs }: Pick<PullContext, 'copy' | 'dialogs'>, pr: Pick<PullRequest, 'url'>): void {
  const url = webUrl(pr);
  if (url) copy(url);
  else dialogs.notice('GitHub gave no web address.', 'error');
}

/** The "…" of a pull request: what the phone's row and page offer. */
export async function pullMenu(context: PullContext, pr: PullRequest, more: readonly { title: string; run: () => unknown }[] = []): Promise<void> {
  const states = menuActions(pr).map((action) => ({ title: ACTION_COPY[action].menu, run: () => changeState(context, pr, action) }));
  const back = pr.state === 'OPEN' ? await sendBackEntries(context, pr) : [];
  await menu(context.dialogs, `Pull request #${pr.number}`, [
    pr.state === 'OPEN' && { title: 'Merge…', run: () => mergePull(context, pr) },
    ...back,
    ...more,
    pr.state === 'OPEN' && { title: 'Change base…', run: () => changeBase(context, pr) },
    ...states,
    { title: 'Copy the address', run: () => copyAddress(context, pr) },
  ]);
}
