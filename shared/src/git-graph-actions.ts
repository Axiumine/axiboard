// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Git Graph actions (run-git-graph-action), with the desktop's confirmations for the ones that lose work.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import type { Refs } from './remote/dto-git';

type GraphAction = {
  label: string;
  actionId: string;
  params: Record<string, unknown>;
  /** Asked first, as the desktop does: "Are you sure?" with this text. */
  confirm?: string;
  destructive?: boolean;
  /** A name to ask for first, put into params[key]. */
  prompt?: { title: string; key: string; initial?: string };
};

type ActionRow = {
  hash: string;
  parents: string[];
  kind: 'commit' | 'stash' | 'uncommitted';
  stashIndex?: number | null;
  stashRef?: string;
  refs?: Refs;
  shortHash: string;
  subject: string;
};

type ActionContext = { currentBranch: string | null; remotes: string[]; upstreams?: Record<string, string | null>; hg?: boolean };
type Known = ActionContext & { upstreams: Record<string, string | null>; hg: boolean };

/** The remote a new branch or a tag goes to: origin when there is one. */
function defaultRemote(remotes: readonly string[]): string | null {
  return remotes.includes('origin') ? 'origin' : remotes[0] || null;
}

/**
 * Pushing a branch: to the remote it tracks, as git chooses it (remotes left empty), or, for a branch that tracks
 * nothing, to the default remote, which it then tracks. The label names the remote. Mercurial (`hg`) has no upstream
 * to set: its push goes to the path named `default`.
 */
function pushAction(branch: string, upstream: string | null | undefined, remotes: readonly string[], hg = false): GraphAction | null {
  if (upstream) return { label: `Push ${branch} to ${upstream.split('/')[0]}`, actionId: 'pushBranch', params: { branch, remotes: [], setUpstream: false, force: 'none' } };
  const remote = hg && remotes.includes('default') ? 'default' : defaultRemote(remotes);
  return remote ? { label: `Push ${branch} to ${remote}${hg ? '' : ' (and track it)'}`, actionId: 'pushBranch', params: { branch, remotes: [remote], setUpstream: !hg, force: 'none' } } : null;
}

/** The same push, overwriting the remote's branch only when nobody moved it meanwhile (--force-with-lease). */
function forcePush(push: GraphAction): GraphAction {
  return {
    ...push,
    label: `Force ${push.label.charAt(0).toLowerCase()}${push.label.slice(1)} (with lease)`,
    params: { ...push.params, force: 'lease' },
    destructive: true,
    confirm: 'This replaces the branch on the remote with yours. Commits there that yours does not have are lost. It is refused if the remote changed since it was last fetched.',
  };
}

/** Merge as one commit of all the changes. */
function squashMerge(from: string, into: string, params: Record<string, unknown>): GraphAction {
  return { label: `Squash merge ${from} into ${into}`, actionId: 'merge', params: { ...params, squash: true }, confirm: `Commit all of ${from} as one commit on ${into}?` };
}

function uncommittedActions(): GraphAction[] {
  return [
    { label: 'Stash the changes', actionId: 'stashPush', params: { includeUntracked: true } },
    { label: 'Discard the changes', actionId: 'resetUncommitted', params: { mode: 'hard' }, confirm: 'This discards all uncommitted changes. Continue?', destructive: true },
    { label: 'Delete untracked files', actionId: 'cleanUntracked', params: { removeDirectories: true }, confirm: 'This permanently deletes untracked files. Continue?', destructive: true },
  ];
}

function stashActions(row: ActionRow): GraphAction[] {
  if (row.stashIndex === null || row.stashIndex === undefined) return [];
  // The hash lets the computer check it is still this stash at that index.
  const stash = { stashRef: row.stashRef ?? `stash@{${row.stashIndex}}`, stashHash: row.hash };
  return [
    { label: 'Apply stash', actionId: 'stashApply', params: stash },
    { label: 'Pop stash', actionId: 'stashPop', params: stash },
    { label: 'New branch from stash…', actionId: 'stashCreateBranch', params: stash, prompt: { title: 'Branch name', key: 'name' } },
    { label: 'Drop stash', actionId: 'stashDrop', params: stash, confirm: `Drop stash "${row.subject}"? This cannot be undone.`, destructive: true },
  ];
}

/** What another local branch than the one checked out offers against it. */
function otherBranchActions(name: string, { currentBranch, hg }: Known): GraphAction[] {
  if (name === currentBranch) return [];
  const actions: GraphAction[] = [{ label: `Check out ${name}`, actionId: 'checkoutBranchImmediate', params: { name } }];
  if (!currentBranch) return actions;
  const ref = { ref: name, refType: 'branch' };
  actions.push({ label: `Merge ${name} into ${currentBranch}`, actionId: 'merge', params: ref });
  if (!hg) actions.push(squashMerge(name, currentBranch, ref));
  actions.push({ label: `Rebase ${currentBranch} onto ${name}`, actionId: 'rebase', params: { upstream: name, refType: 'branch' } });
  return actions;
}

function headActions(name: string, known: Known): GraphAction[] {
  const actions = otherBranchActions(name, known);
  const push = pushAction(name, known.upstreams[name], known.remotes, known.hg);
  if (push) actions.push(push);
  if (push && !known.hg) actions.push(forcePush(push));
  actions.push({ label: `Rename ${name}…`, actionId: 'renameBranch', params: { oldName: name }, prompt: { title: 'New name', key: 'newName', initial: name } });
  if (name !== known.currentBranch) actions.push({ label: `Delete ${name}`, actionId: 'deleteBranch', params: { name }, confirm: `Delete branch ${name}?`, destructive: true });
  return actions;
}

function remoteActions(remote: string, name: string, { currentBranch, hg }: Known): GraphAction[] {
  const actions: GraphAction[] = [{ label: `Check out ${remote}/${name}`, actionId: 'checkoutRemoteBranch', params: { remote, shortName: name } }];
  if (currentBranch) actions.push({ label: `Pull ${remote}/${name} into ${currentBranch}`, actionId: 'pullBranch', params: { remote, shortName: name } });
  if (!hg) {
    if (currentBranch) actions.push(squashMerge(`${remote}/${name}`, currentBranch, { ref: name, refType: 'remote-branch', remote }));
    actions.push({ label: `Fetch ${remote}/${name} into a local branch…`, actionId: 'fetchIntoLocalBranch', params: { remote, shortName: name }, prompt: { title: 'Local branch', key: 'localName', initial: name } });
  }
  actions.push({ label: `Delete ${remote}/${name}`, actionId: 'deleteRemoteBranch', params: { remote, shortName: name }, confirm: `Delete branch ${name} on remote ${remote}?`, destructive: true });
  return actions;
}

function tagActions(name: string, { remotes }: Known): GraphAction[] {
  const remote = defaultRemote(remotes);
  const actions: GraphAction[] = remote ? [{ label: `Push tag ${name} to ${remote}`, actionId: 'pushTag', params: { tagName: name, remotes: [remote] } }] : [];
  actions.push({ label: `Delete tag ${name}`, actionId: 'deleteTag', params: { name }, confirm: `Delete tag ${name}?`, destructive: true });
  return actions;
}

function resetActions(commit: string, branch: string): GraphAction[] {
  return [
    { label: `Reset ${branch} here (keep changes)`, actionId: 'resetToCommit', params: { commit, mode: 'mixed' } },
    { label: `Reset ${branch} here (discard changes)`, actionId: 'resetToCommit', params: { commit, mode: 'hard' }, confirm: 'This discards all uncommitted and committed changes since this point. Continue?', destructive: true },
  ];
}

function commitActions(row: ActionRow, { currentBranch }: Known): GraphAction[] {
  const commit = row.hash;
  const merge = row.parents.length > 1;
  const parent = merge ? { commit, parent: 1 } : { commit };
  const actions: GraphAction[] = [
    { label: 'Check out this commit', actionId: 'checkoutCommit', params: { commit }, confirm: 'Checking out a specific commit leaves the repository in a detached HEAD state.' },
    { label: 'New branch here…', actionId: 'createBranch', params: { commit, checkOut: false }, prompt: { title: 'Branch name', key: 'name' } },
    { label: 'New tag here…', actionId: 'addTag', params: { commit, type: 'lightweight' }, prompt: { title: 'Tag name', key: 'name' } },
    { label: 'Cherry-pick', actionId: 'cherryPick', params: parent },
    { label: 'Revert', actionId: 'revert', params: parent },
  ];
  if (currentBranch) actions.push(...resetActions(commit, currentBranch));
  if (!merge) actions.push({ label: 'Drop this commit', actionId: 'dropCommit', params: { commit }, confirm: `Are you sure you want to drop commit ${row.shortHash}? This cannot be undone.`, destructive: true });
  return actions;
}

/** What a row of the graph offers, given the branch checked out, the remotes and what each branch tracks. */
function rowActions(row: ActionRow, { currentBranch, remotes, upstreams = {}, hg = false }: ActionContext): GraphAction[] {
  if (row.kind === 'uncommitted') return uncommittedActions();
  if (row.kind === 'stash') return stashActions(row);
  const known: Known = { currentBranch, remotes, upstreams, hg };
  const refs = row.refs || { heads: [], remotes: [], tags: [] };
  return [...refs.heads.flatMap((name) => headActions(name, known)), ...refs.remotes.flatMap(({ remote, name }) => remoteActions(remote, name, known)), ...refs.tags.flatMap((name) => tagActions(name, known)), ...commitActions(row, known)];
}

const NETWORK_ACTIONS: readonly string[] = ['fetchAllRemotes', 'fetchIntoLocalBranch', 'pullBranch', 'pushBranch', 'pushTag', 'deleteRemoteBranch'];

/** Whether an action talks to a remote, as Pull does: one of them at a time, as on the desktop. */
const usesNetwork = ({ actionId }: Pick<GraphAction, 'actionId'>): boolean => NETWORK_ACTIONS.includes(actionId);

/** deleteBranch failed because the branch is not merged: the desktop offers to force it. */
function forceRetry(action: GraphAction, error: string): GraphAction | null {
  if (action.actionId !== 'deleteBranch' || !/not fully merged/i.test(error)) return null;
  const name = String(action.params['name']);
  return { ...action, params: { ...action.params, forceDelete: true }, confirm: `Branch "${name}" is not fully merged. Force delete anyway?` };
}

/** What an archive can be made of on a commit row: its branches and tags, else the commit itself. */
type ArchiveTarget = { ref: string; refType: 'hash' | 'branch' | 'tag' | 'remote-branch'; remote?: string; suggestedName: string };

function archiveTargets(row: Pick<ActionRow, 'kind' | 'refs' | 'hash' | 'shortHash'>): ArchiveTarget[] {
  if (row.kind !== 'commit') return [];
  const refs = row.refs ?? { heads: [], remotes: [], tags: [] };
  const targets: ArchiveTarget[] = [
    ...refs.heads.map((name) => ({ ref: name, refType: 'branch' as const, suggestedName: name })),
    ...refs.remotes.map(({ remote, name }) => ({ ref: name, refType: 'remote-branch' as const, remote, suggestedName: `${remote}-${name}` })),
    ...refs.tags.map((name) => ({ ref: name, refType: 'tag' as const, suggestedName: name })),
  ];
  return targets.length ? targets : [{ ref: row.hash, refType: 'hash', suggestedName: row.shortHash }];
}

export type { GraphAction, ActionRow, ActionContext, ArchiveTarget };

export { defaultRemote, pushAction, rowActions, usesNetwork, forceRetry, archiveTargets };
