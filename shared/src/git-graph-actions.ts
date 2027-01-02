// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a row of the Git Graph offers (run-git-graph-action): each action with the form it asks first, the desktop's own
// dialog of that action (git-graph-form.ts), so its options and its confirmations are the same everywhere.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import type { ActionForm } from './git-graph-form';
import { addTagForm, checkoutCommitForm, cherryPickForm, createBranchForm, dropCommitForm, mergeForm, pullBranchForm, rebaseForm, resetFileForm, resetToCommitForm, revertForm } from './git-graph-forms';
import { checkoutRemoteBranchForm, deleteBranchForm, deleteRemoteBranchForm, deleteTagForm, fetchIntoLocalBranchForm, pushBranchForm, pushTagForm, renameBranchForm } from './git-graph-ref-forms';
import { cleanUntrackedForm, dropStashForm, resetUncommittedForm, restoreStashForm, stashBranchForm, stashPushForm } from './git-graph-tree-forms';
import { suggestNextTagName } from './git-ref-name';
import { hgWords } from './hg-words';
import { isRecord } from './is-record';
import type { Refs } from './remote/dto-git';

type GraphAction = {
  label: string;
  /** The action it runs, or the first one its form runs. */
  actionId: string;
  /** What it runs with, when it asks nothing. */
  params: Record<string, unknown>;
  /** What it asks first; without one it runs at once. */
  form?: ActionForm;
  destructive?: boolean;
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

type ActionContext = {
  currentBranch: string | null;
  /** The commit checked out: nothing to merge or to rebase onto there. */
  headHash?: string | null;
  remotes: string[];
  /** What each local branch tracks. */
  upstreams?: Record<string, string | null>;
  hg?: boolean;
  /** Every branch of the remotes, for deleting a branch there too. */
  remoteBranches?: readonly { remote: string; name: string }[];
  /** Every tag, for the name a new one starts from. */
  tags?: readonly string[];
  /** What the user set the dialogs to start from (the preferences' `dialogDefaults`). */
  defaults?: unknown;
  /** Whether the app opens the terminal an interactive rebase is run in. */
  interactive?: boolean;
};
type Known = Required<Omit<ActionContext, 'defaults'>> & { given: (dialog: string) => { given: Readonly<Record<string, unknown>> | null; spaces: string | undefined } };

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

/** An action that asks with a form. */
const asking = (label: string, actionId: string, form: ActionForm): GraphAction => ({ label: `${label}…`, actionId, params: {}, form, ...(form.danger ? { destructive: true } : {}) });

function uncommittedActions({ given }: Known): GraphAction[] {
  return [asking('Stash uncommitted changes', 'stashPush', stashPushForm(given('stashUncommittedChanges'))), asking('Reset uncommitted changes', 'resetUncommitted', resetUncommittedForm(given('resetUncommittedChanges'))), asking('Clean untracked files', 'cleanUntracked', cleanUntrackedForm(given('cleanUntracked')))];
}

function stashActions(row: ActionRow, { given, hg }: Known): GraphAction[] {
  if (row.stashIndex === null || row.stashIndex === undefined) return [];
  // The hash lets the computer check it is still this stash at that index.
  const stash = { stashRef: row.stashRef ?? `stash@{${row.stashIndex}}`, hash: row.hash, label: row.subject };
  return [
    asking('Apply Stash', 'stashApply', restoreStashForm(false, { ...stash, ...given('applyStash'), hg })),
    asking('Pop Stash', 'stashPop', restoreStashForm(true, { ...stash, ...given('popStash'), hg })),
    asking('New branch from Stash', 'stashCreateBranch', stashBranchForm({ ...stash, ...given('') })),
    asking('Drop Stash', 'stashDrop', dropStashForm(stash)),
  ];
}

/** What another local branch than the one checked out offers against it. */
function otherBranchActions(name: string, { currentBranch: into, given, hg, interactive }: Known): GraphAction[] {
  if (name === into) return [];
  const actions: GraphAction[] = [{ label: `Check out ${name}`, actionId: 'checkoutBranchImmediate', params: { name } }];
  if (!into) return actions;
  const branch = { into, ref: name, refType: 'branch', hg };
  actions.push(asking(`Merge ${name} into ${into}`, 'merge', mergeForm({ ...branch, ...given('merge') })), asking(`Rebase ${into} onto ${name}`, 'rebase', rebaseForm({ ...branch, ...given('rebase'), interactive })));
  return actions;
}

/** The remote a push starts from: the one the branch tracks, Mercurial's `default`, or the usual one. */
function pushesTo(name: string, { upstreams, remotes, hg }: Known): string | null {
  const tracked = remotes.find((remote) => upstreams[name]?.startsWith(`${remote}/`));
  return tracked ?? (hg && remotes.includes('default') ? 'default' : defaultRemote(remotes));
}

function headActions(name: string, known: Known): GraphAction[] {
  const { currentBranch, given, hg, remotes, remoteBranches } = known;
  const actions = otherBranchActions(name, known);
  if (remotes.length) actions.push(asking(`Push ${name}`, 'pushBranch', pushBranchForm({ name, remotes, to: pushesTo(name, known), hg, ...given('pushBranch') })));
  actions.push(asking(`Rename ${name}`, 'renameBranch', renameBranchForm({ oldName: name, ...given('') })));
  const there = remoteBranches.filter((branch) => branch.name === name).map((branch) => branch.remote);
  if (name !== currentBranch) actions.push(asking(`Delete ${name}`, 'deleteBranch', deleteBranchForm({ name, remotes: there, ...given('deleteBranch') })));
  return actions;
}

function remoteActions(remote: string, shortName: string, { currentBranch: into, given, hg }: Known): GraphAction[] {
  const name = `${remote}/${shortName}`;
  const actions = [asking(`Check out ${name}`, 'checkoutRemoteBranch', checkoutRemoteBranchForm({ remote, shortName, ...given('') }))];
  if (into) {
    actions.push(asking(`Merge ${name} into ${into}`, 'merge', mergeForm({ into, ref: shortName, refType: 'remote-branch', remote, hg, ...given('merge') })), asking(`Pull ${name} into ${into}`, 'pullBranch', pullBranchForm({ into, remote, shortName, hg, ...given('pullBranch') })));
  }
  actions.push(asking(`Fetch ${name} into a local branch`, 'fetchIntoLocalBranch', fetchIntoLocalBranchForm({ remote, shortName, localName: shortName, asksName: true, ...given('fetchIntoLocalBranch') })), asking(`Delete ${name}`, 'deleteRemoteBranch', deleteRemoteBranchForm({ remote, shortName })));
  return actions;
}

function tagActions(name: string, { remotes }: Known): GraphAction[] {
  const push = remotes.length ? [asking(`Push tag ${name}`, 'pushTag', pushTagForm({ name, remotes, to: defaultRemote(remotes) }))] : [];
  return [...push, asking(`Delete tag ${name}`, 'deleteTag', deleteTagForm({ name, remotes }))];
}

/** What a commit offers against the branch checked out: nothing to merge where that branch already is. */
function ontoCommitActions(row: ActionRow, { currentBranch: into, headHash, given, hg, interactive }: Known): GraphAction[] {
  if (!into) return [];
  const commit = { into, ref: row.hash, refType: 'hash', hg };
  const join = [asking(`Merge this commit into ${into}`, 'merge', mergeForm({ ...commit, ...given('merge') })), asking(`Rebase ${into} onto this commit`, 'rebase', rebaseForm({ ...commit, label: row.shortHash, interactive, ...given('rebase') }))];
  return [...(row.hash === headHash ? [] : join), asking(`Reset ${into} to this commit`, 'resetToCommit', resetToCommitForm({ commit: row.hash, into, ...given('resetCurrentBranchToCommit') }))];
}

type DroppableCommit = { parents?: string[] | undefined; children?: { parents?: string[] | undefined }[] | undefined };

/** Whether the Git Graph's menu on a computer offers Drop…: it needs exactly one child that is no merge, and a parent of its own to rebase onto. */
function commitDropVisible(commit: DroppableCommit | null | undefined): boolean {
  if (!commit) return false;
  const parents = commit.parents || [];
  if (parents.length === 0) return false; // root commit — nothing to rebase onto
  if (parents.length >= 2) return false; // merge commit
  const children = commit.children || [];
  if (children.length !== 1) return false;
  return children.every((child) => (child.parents || []).length < 2);
}

function commitActions(row: ActionRow, known: Known): GraphAction[] {
  const { given, remotes, tags } = known;
  const commit = { commit: row.hash, short: row.shortHash, parents: row.parents };
  return [
    asking('Check out this commit', 'checkoutCommit', checkoutCommitForm(commit)),
    asking('New branch here', 'createBranch', createBranchForm({ ...commit, ...given('createBranch') })),
    asking('New tag here', 'addTag', addTagForm({ ...commit, remotes, suggested: suggestNextTagName(tags), ...given('addTag') })),
    asking('Cherry Pick', 'cherryPick', cherryPickForm({ ...commit, ...given('cherryPick') })),
    asking('Revert', 'revert', revertForm(commit)),
    ...ontoCommitActions(row, known),
    ...(row.parents.length > 1 ? [] : [asking('Drop this commit', 'dropCommit', dropCommitForm(commit))]),
  ];
}

/** What a dialog starts from, as the user's preferences say, and how the spaces of a name are written. */
function givenBy(defaults: unknown): Known['given'] {
  const all = isRecord(defaults) ? defaults : {};
  const spaces = all['referenceInputSpaceSubstitution'];
  return (dialog) => {
    const given = all[dialog];
    return { given: isRecord(given) ? given : null, spaces: typeof spaces === 'string' ? spaces : undefined };
  };
}

/** An action in Mercurial's words. */
function inHg(action: GraphAction): GraphAction {
  const { form } = action;
  return { ...action, label: hgWords(action.label), ...(form ? { form: { ...form, title: hgWords(form.title), submit: hgWords(form.submit) } } : {}) };
}

function actionsOf(row: ActionRow, known: Known): GraphAction[] {
  if (row.kind === 'uncommitted') return uncommittedActions(known);
  if (row.kind === 'stash') return stashActions(row, known);
  const refs = row.refs || { heads: [], remotes: [], tags: [] };
  return [...refs.heads.flatMap((name) => headActions(name, known)), ...refs.remotes.flatMap(({ remote, name }) => remoteActions(remote, name, known)), ...refs.tags.flatMap((name) => tagActions(name, known)), ...commitActions(row, known)];
}

/** What a row of the graph offers, given the branch checked out, the remotes and what each branch tracks. */
function rowActions(row: ActionRow, context: ActionContext): GraphAction[] {
  const { currentBranch, headHash = null, remotes, upstreams = {}, hg = false, remoteBranches = [], tags = [], interactive = false } = context;
  const actions = actionsOf(row, { currentBranch, headHash, remotes, upstreams, hg, remoteBranches, tags, interactive, given: givenBy(context.defaults) });
  return hg ? actions.map(inHg) : actions;
}

/** Puts a file back as it was at a commit, from the menu of a file of that commit. */
const resetFileAction = ({ hash, shortHash }: Pick<ActionRow, 'hash' | 'shortHash'>, path: string): GraphAction => asking('Reset File to this Revision', 'resetFileToRevision', resetFileForm({ commit: hash, short: shortHash, path }));

const NETWORK_ACTIONS: readonly string[] = ['fetchAllRemotes', 'fetchIntoLocalBranch', 'pullBranch', 'pushBranch', 'pushTag', 'deleteRemoteBranch'];

/** Whether an action talks to a remote, as Pull does: one of them at a time, as on the desktop. */
const usesNetwork = ({ actionId }: Pick<GraphAction, 'actionId'>): boolean => NETWORK_ACTIONS.includes(actionId);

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

export { defaultRemote, pushAction, commitDropVisible, rowActions, resetFileAction, usesNetwork, archiveTargets };
