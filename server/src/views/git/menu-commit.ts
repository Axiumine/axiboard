// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus of a commit, of the Uncommitted Changes and of a stash, as the desktop's, in its order.
import { branchNameOf } from '@axiboard/shared/git-graph-branch-name';
import { issueParts } from '@axiboard/shared/git-forge-links';
import { commitDropVisible } from '@axiboard/shared/git-graph-actions';
import { refNameError, suggestNextTagName } from '@axiboard/shared/git-ref-name';
import type { RepoRow } from '@axiboard/shared/git-multi-history';
import { mergeDialog, rebaseDialog, type Ref } from './branch-dialogs';
import { stashName } from './graph-columns';
import { addTagDialog, alwaysAccepts, checkoutCommitDialog, cherryPickDialog, createBranchDialog, resetDialog, revertDialog, type AtCommit } from './commit-dialogs';
import { viewIssue } from './forge-links';
import { linkingOf } from './issue-text';
import type { MenuFacts } from './menu-facts';
import { entry, worded, type MenuDoes, type MenuEntry } from './menu-model';
import { cleanDialog, resetUncommittedDialog, restoreStashDialog, stashBranchDialog, stashPushDialog, type AtStash } from './tree-dialogs';

export interface RowAsked {
  readonly row: RepoRow;
  readonly facts: MenuFacts;
  readonly does: MenuDoes;
  /** The repository, as the "Always Accept" of a checkout knows it. */
  readonly repository: string;
}

const atCommit = ({ sha, shortHash, parents }: RepoRow): AtCommit => ({ hash: sha, shortHash, parents });

/** Every tag of the repository: the next one's name follows theirs. */
const tagNames = ({ refs }: MenuFacts): string[] => (refs?.tags ?? []).map((tag) => tag.name);

function checkout({ row, does, repository }: RowAsked): Promise<void> {
  const commit = atCommit(row);
  if (alwaysAccepts(repository)) return does.run({ label: 'Checkout Commit', actionId: 'checkoutCommit', params: { commit: commit.hash } });
  does.open(checkoutCommitDialog(repository, commit));
  return Promise.resolve();
}

function revert({ row, facts, does }: RowAsked): Promise<void> {
  const commit = atCommit(row);
  if (commit.parents.length >= 2) {
    does.open(revertDialog(commit));
    return Promise.resolve();
  }
  const title = worded(facts.hg, `Revert Commit ${commit.shortHash}`);
  const yes = worded(facts.hg, 'Revert');
  return does.run({ label: yes, actionId: 'revert', params: { commit: commit.hash }, onHead: true, question: { title, text: 'Reverts this commit on top of the current branch.', yes } });
}

function drop({ row, does }: RowAsked): Promise<void> {
  const question = { title: 'Drop Commit', text: `Are you sure you want to drop commit ${row.shortHash}? This cannot be undone.`, yes: 'Drop', danger: true };
  return does.run({ label: 'Drop', actionId: 'dropCommit', params: { commit: row.sha }, onHead: true, question });
}

const droppable = ({ row, facts }: RowAsked): boolean =>
  commitDropVisible({
    parents: row.parents,
    children: facts.rows.filter((one) => one.kind === 'commit' && one.parents.includes(row.sha)),
  });

/** Tag, branch, checkout, cherry pick, revert and drop. */
function makingEntries(asked: RowAsked): MenuEntry[] {
  const { row, facts, does } = asked;
  const commit = atCommit(row);
  const word = (title: string): string => worded(facts.hg, title);
  const here = row.isHead ? [] : [entry('commit', 'checkout', 'Checkout…', () => checkout(asked))];
  const dropped = droppable(asked) ? [entry('commit', 'drop', 'Drop…', () => drop(asked))] : [];
  return [
    entry('commit', 'addTag', 'Add Tag…', () => does.open(addTagDialog(facts, commit, suggestNextTagName(tagNames(facts))))),
    entry('commit', 'createBranch', 'Create Branch…', () => does.open(createBranchDialog(facts, commit))),
    ...here,
    entry('commit', 'cherrypick', word('Cherry Pick…'), () => does.open(cherryPickDialog(facts, commit))),
    entry('commit', 'revert', word('Revert…'), () => revert(asked)),
    ...dropped,
  ];
}

/** Merge and rebase onto the commit, but where the current branch is there already; then reset. */
function movingEntries({ row, facts, does }: RowAsked): MenuEntry[] {
  const { branch } = facts.head;
  const onto: Ref = { ref: row.sha, refType: 'hash', label: row.shortHash };
  const join = [entry('commit', 'merge', 'Merge into current branch…', () => does.open(mergeDialog(facts, onto, branch))), entry('commit', 'rebase', 'Rebase current branch on this Commit…', () => does.open(rebaseDialog(facts, onto, { current: branch, interactive: does.interactive })))];
  const tip = branch !== null && row.isHead;
  return [...(tip ? [] : join), entry('commit', 'resetCurrentBranchToCommit', 'Reset current branch to this Commit…', () => does.open(resetDialog(facts, atCommit(row), branch)))];
}

/** The links of the subject, which the desktop opens by a click: here from the keyboard too. */
function issueEntries(asked: RowAsked): MenuEntry[] {
  const parts = issueParts(asked.row.subject, linkingOf(asked.facts.config));
  return parts.flatMap(({ text, url }) => (url === undefined ? [] : [entry('commit', 'viewIssue', `View Issue ${text}`, () => viewIssue(asked, url))]));
}

function copyEntries({ row, facts, does }: RowAsked): MenuEntry[] {
  const branch = branchNameOf(facts.rows, row.sha, facts.head.branch);
  // Node Knowledge compares with Git alone: the desktop offers no impact on Mercurial.
  const impact = !facts.hg && does.link.has('get-knowledge-status') ? [entry('commit', 'knowledgeImpact', 'Impact of the changes since this Commit', () => does.impact('since', row.sha))] : [];
  return [
    ...impact,
    entry('commit', 'copyHash', 'Copy Commit Hash to Clipboard', () => does.copy(row.sha)),
    entry('commit', 'copySubject', 'Copy Commit Subject to Clipboard', () => does.copy(row.subject)),
    ...(branch ? [entry('commit', 'copyBranchName', 'Copy Branch Name to Clipboard', () => does.copy(branch))] : []),
  ];
}

export const commitEntries = (asked: RowAsked): MenuEntry[] => [...makingEntries(asked), ...movingEntries(asked), ...issueEntries(asked), ...copyEntries(asked)];

export function uncommittedEntries({ facts, does }: RowAsked): MenuEntry[] {
  const word = (title: string): string => worded(facts.hg, title);
  const clean = facts.untracked ? [entry('uncommittedChanges', 'clean', 'Clean untracked files…', () => does.open(cleanDialog(facts)))] : [];
  const impact = !facts.hg && does.link.has('get-knowledge-status') ? [entry('uncommittedChanges', 'knowledgeImpact', 'Impact of the uncommitted changes', () => does.impact('uncommitted', ''))] : [];
  return [
    entry('uncommittedChanges', 'stash', word('Stash uncommitted changes…'), () => does.open(stashPushDialog(facts))),
    entry('uncommittedChanges', 'reset', 'Reset uncommitted changes…', () => does.open(resetUncommittedDialog(facts))),
    ...clean,
    ...impact,
    entry('uncommittedChanges', 'openSourceControlView', 'Open in Changes', does.changes),
  ];
}

/** None for a stash whose place is not known. The hash lets the computer check it is still this one there. */
export function stashEntries({ row, facts, does }: RowAsked): MenuEntry[] {
  if (row.stashIndex === null || row.stashIndex === undefined) return [];
  const stash: AtStash = { stashRef: stashName(row), stashHash: row.sha, label: row.subject };
  const word = (title: string): string => worded(facts.hg, title);
  // The desktop rewords a dialog's title on Mercurial, not its text.
  const question = { title: word('Drop Stash'), text: `Drop stash "${stash.label}"? This cannot be undone.`, yes: 'Drop', danger: true };
  const ids = { stashRef: stash.stashRef, stashHash: stash.stashHash };
  return [
    entry('stash', 'apply', word('Apply Stash…'), () => does.open(restoreStashDialog(facts, 'stashApply', stash))),
    entry('stash', 'createBranch', word('Create Branch from Stash…'), () => does.open(stashBranchDialog(facts, stash, refNameError))),
    entry('stash', 'pop', word('Pop Stash…'), () => does.open(restoreStashDialog(facts, 'stashPop', stash))),
    entry('stash', 'drop', word('Drop Stash…'), () => does.run({ label: word('Drop Stash'), actionId: 'stashDrop', params: ids, question })),
    entry('stash', 'copyName', word('Copy Stash Name to Clipboard'), () => does.copy(stash.label)),
    entry('stash', 'copyHash', word('Copy Stash Hash to Clipboard'), () => does.copy(stash.stashHash)),
  ];
}
