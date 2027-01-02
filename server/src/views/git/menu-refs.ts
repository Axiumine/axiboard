// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus of the names on a commit: a local branch, a remote's branch and a tag, as the desktop's, each entry headed
// by its name.
import { archiveTargets, type ArchiveTarget } from '@axiboard/shared/git-graph-actions';
import { buildIssueUrl, pullRequestUrl, type PullRequestProvider } from '@axiboard/shared/git-links';
import { isRecord } from '@axiboard/shared/is-record';
import type { RepoRow } from '@axiboard/shared/git-multi-history';
import { checkoutRemoteDialog, deleteBranchDialog, fetchIntoDialog, mergeDialog, pullIntoDialog, pushDialog, rebaseDialog, renameBranchDialog, type Ref } from './branch-dialogs';
import { requestPlace, viewIssue } from './forge-links';
import { linkingOf } from './issue-text';
import { linkDialog } from './link-dialogs';
import { entry, worded, type Category, type MenuEntry } from './menu-model';
import type { RowAsked } from './menu-commit';
import { deleteTagDialog, pushTagDialog } from './tag-dialogs';

/** What is shown of a ref beside its menu: a tag's details, and an archive. */
export interface RefExtras {
  readonly tagDetails: (name: string) => unknown;
  readonly archive: (target: ArchiveTarget) => unknown;
}

/** Of the row only its names are read, and the commit an archive of one with none is of. */
type Asked = Omit<RowAsked, 'row'> & { readonly row: Pick<RepoRow, 'refs' | 'sha' | 'shortHash'>; readonly extras: RefExtras };

/** Builds the entries of one name: its title, and what it does. */
type Add = (id: string, label: string, run: () => unknown) => MenuEntry;

const adds =
  (category: Category, name: string, hg: boolean): Add =>
  (id, label, run) =>
    entry(category, id, `${name}: ${worded(hg, label)}`, run);

const archiveEntry = ({ does, extras }: Asked, add: Add, target: ArchiveTarget): MenuEntry[] => (does.link.has('create-git-graph-archive') ? [add('createArchive', 'Create Archive', () => extras.archive(target))] : []);

/** "Select in Branches Dropdown", or "Unselect" for one that is there. */
function pickEntry({ does }: Asked, add: Add, name: string): MenuEntry {
  const on = does.picks.selected(name);
  return add(on ? 'unselect' : 'select', `${on ? 'Unselect' : 'Select'} in Branches Dropdown`, () => does.picks.set(name, !on));
}

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** The repository's Pull Request Creation, as it was saved. */
function providerOf(saved: unknown): PullRequestProvider | null {
  if (!isRecord(saved)) return null;
  const { kind, name, templateUrl, sourceRemote, destRemote, destBranch } = saved;
  return { kind: text(kind), name: text(name), templateUrl: text(templateUrl), sourceRemote: text(sourceRemote), destRemote: text(destRemote), destBranch: text(destBranch) };
}

/** The form of the new request where the terminal has one, and the forge's address, which the desktop opens. */
function requestEntries({ facts, does }: Asked, add: Add, branch: { name: string; remote?: string }): MenuEntry[] {
  const provider = providerOf(facts.config['pullRequestProvider']);
  const url = pullRequestUrl({ provider, remotes: facts.remoteList, defaultBranch: facts.head.branch ?? undefined, branch: branch.name, remoteName: branch.remote });
  if (!url) return [];
  const show = (): void => does.open(linkDialog('Create Pull Request', url));
  const place = facts.hg ? null : requestPlace(provider, facts.remoteList, branch);
  if (!place) return [add('createPullRequest', 'Create Pull Request…', show)];
  // One id for both: the desktop's preference that hides the entry hides them together.
  return [add('createPullRequest', 'Create Pull Request…', () => does.forge(place, show)), add('createPullRequest', 'Pull Request Address…', show)];
}

/** View Issue and Create Pull Request, for a branch whose name and repository give an address. */
function linkEntries(asked: Asked, add: Add, branch: { name: string; remote?: string }): MenuEntry[] {
  const issue = buildIssueUrl(linkingOf(asked.facts.config), branch.name);
  return [...(issue ? [add('viewIssue', 'View Issue', () => viewIssue(asked, issue))] : []), ...requestEntries(asked, add, branch)];
}

/** Merge and rebase the current branch with another: none while HEAD is detached, for a local one. */
function joinEntries({ facts, does }: Asked, add: Add, from: Ref): MenuEntry[] {
  const current = facts.head.branch;
  return [add('merge', 'Merge into current branch…', () => does.open(mergeDialog(facts, from, current))), add('rebase', 'Rebase current branch on Branch…', () => does.open(rebaseDialog(facts, from, { current, interactive: does.interactive })))];
}

/** The changes of a branch are read from the files on disk: only the one that is checked out has them. Git alone. */
function seeEntries({ facts, does }: Asked, add: Add, name: string): MenuEntry[] {
  return name === facts.head.branch && !facts.hg ? [add('seeBranchChanges', 'See Branch Changes', () => does.branchChanges())] : [];
}

/** What only a branch that is not checked out offers. */
function otherBranchEntries(asked: Asked, add: Add, name: string): { first: MenuEntry[]; rest: MenuEntry[] } {
  const { facts, does } = asked;
  const remotes = (facts.refs?.remotes ?? []).filter((ref) => ref.name === name).map((ref) => ref.remote);
  const checkout = add('checkout', 'Checkout Branch', () => does.run({ label: 'Checkout Branch', actionId: 'checkoutBranchImmediate', params: { name } }));
  const remove = add('delete', 'Delete Branch…', () => does.open(deleteBranchDialog(facts, name, remotes)));
  return { first: [checkout], rest: [remove, ...joinEntries(asked, add, { ref: name, refType: 'branch', label: name })] };
}

function branchEntries(asked: Asked, name: string): MenuEntry[] {
  const { facts, does } = asked;
  const add = adds('branch', name, facts.hg);
  const other = name === facts.head.branch ? { first: [], rest: [] } : otherBranchEntries(asked, add, name);
  return [
    ...seeEntries(asked, add, name),
    ...other.first,
    add('rename', 'Rename Branch…', () => does.open(renameBranchDialog(facts, name))),
    ...other.rest,
    add('push', 'Push Branch…', () => does.open(pushDialog(facts, name))),
    ...linkEntries(asked, add, { name }),
    ...archiveEntry(asked, add, { ref: name, refType: 'branch', suggestedName: name }),
    pickEntry(asked, add, name),
    add('copyName', 'Copy Branch Name to Clipboard', () => does.copy(name)),
  ];
}

/** Fetch into the local branch of the same name, which the checked-out one cannot take. */
function fetchEntries({ facts, does }: Asked, add: Add, { remote, name }: { remote: string; name: string }): MenuEntry[] {
  const local = facts.refs?.heads.some((head) => head.name === name) === true;
  if (!local || name === facts.head.branch) return [];
  return [add('fetchIntoLocalBranch', 'Fetch into local branch…', () => does.open(fetchIntoDialog(facts, remote, name)))];
}

function remoteEntries(asked: Asked, { remote, name }: { remote: string; name: string }): MenuEntry[] {
  const { facts, does } = asked;
  const full = `${remote}/${name}`;
  const add = adds('remoteBranch', full, facts.hg);
  const question = { title: 'Delete Remote Branch', text: `Delete branch ${name} on remote ${remote}?`, yes: 'Delete Branch', danger: true };
  return [
    add('checkout', 'Checkout Branch…', () => does.open(checkoutRemoteDialog(facts, remote, name))),
    add('delete', 'Delete Remote Branch…', () => does.run({ label: 'Delete Branch', actionId: 'deleteRemoteBranch', params: { remote, shortName: name }, question })),
    ...fetchEntries(asked, add, { remote, name }),
    ...joinEntries(asked, add, { ref: name, refType: 'remote-branch', remote, label: full }),
    add('pull', 'Pull into current branch…', () => does.open(pullIntoDialog(facts, { remote, shortName: name }, facts.head.branch))),
    ...linkEntries(asked, add, { name, remote }),
    ...archiveEntry(asked, add, { ref: name, refType: 'remote-branch', remote, suggestedName: `${remote}-${name}` }),
    pickEntry(asked, add, full),
    add('copyName', 'Copy Branch Name to Clipboard', () => does.copy(name)),
  ];
}

/** With no remote there is nowhere to delete it or push it to. */
function deleteTag({ facts, does }: Asked, name: string): Promise<void> {
  if (facts.remotes.length) {
    does.open(deleteTagDialog(facts, name));
    return Promise.resolve();
  }
  const question = { title: 'Delete Tag', text: `Delete tag ${name}?`, yes: 'Delete Tag', danger: true };
  return does.run({ label: 'Delete Tag', actionId: 'deleteTag', params: { name }, question });
}

function tagEntries(asked: Asked, name: string): MenuEntry[] {
  const { facts, does, extras } = asked;
  const add = adds('tag', `Tag ${name}`, facts.hg);
  // Of a tag whose kind is not told, the details are offered.
  const lightweight = facts.refs?.tags?.find((tag) => tag.name === name)?.annotated === false;
  const details = !lightweight && does.link.has('get-git-graph-tag-details') ? [add('viewDetails', 'View Details', () => extras.tagDetails(name))] : [];
  return [
    ...details,
    add('delete', 'Delete Tag…', () => deleteTag(asked, name)),
    ...(facts.remotes.length ? [add('push', 'Push Tag…', () => does.open(pushTagDialog(facts, name)))] : []),
    ...archiveEntry(asked, add, { ref: name, refType: 'tag', suggestedName: name }),
    add('copyName', 'Copy Tag Name to Clipboard', () => does.copy(name)),
  ];
}

/** Every name on the commit, then, on one with none, an archive of the commit itself. */
export function refEntries(asked: Asked): MenuEntry[] {
  const refs = asked.row.refs ?? { heads: [], remotes: [], tags: [] };
  const own = [...refs.heads.flatMap((name) => branchEntries(asked, name)), ...refs.remotes.flatMap((ref) => remoteEntries(asked, ref)), ...refs.tags.flatMap((name) => tagEntries(asked, name))];
  if (refs.heads.length + refs.remotes.length + refs.tags.length > 0) return own;
  const add: Add = (id, label, run) => entry('commit', id, label, run);
  return archiveTargets({ kind: 'commit', hash: asked.row.sha, shortHash: asked.row.shortHash }).flatMap((target) => archiveEntry(asked, add, target));
}
