// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs of the Git Graph's actions, each a form of the shared modules (git-graph-forms.ts, git-graph-ref-forms.ts
// and git-graph-tree-forms.ts) opened by action-form.ts: dialogs.ts has what every dialog takes.
import { isOn } from '../../../../../shared/src/git-graph-form';
import { addTagForm, checkoutCommitForm, cherryPickForm, createBranchForm, dropCommitForm, mergeForm, pullBranchForm, rebaseForm, resetFileForm, resetToCommitForm, revertForm } from '../../../../../shared/src/git-graph-forms';
import { checkoutRemoteBranchForm, deleteBranchForm, deleteRemoteBranchForm, deleteTagForm, fetchIntoLocalBranchForm, pushBranchForm, pushTagForm, renameBranchForm } from '../../../../../shared/src/git-graph-ref-forms';
import { cleanUntrackedForm, dropStashForm, resetUncommittedForm, restoreStashForm, stashBranchForm, stashPushForm } from '../../../../../shared/src/git-graph-tree-forms';
import { showActionForm } from './action-form';
import { type ActionResult, type DialogContext, type ParentHash, type RemoteRef, type Outcome, gitGraphCheckoutAlwaysAccept, gitGraphCheckoutAlwaysAcceptKey, gitGraphRunDialogAction } from './dialog-core';

interface CommitParams extends DialogContext {
  commitHash?: string;
  commitShortHash?: string;
}

interface BranchOfRemoteParams extends DialogContext {
  remote?: string;
  shortName?: string;
}

/** What the user's preferences say of a dialog. */
const asked = ({ defaults, spaceSubstitution }: DialogContext) => ({ given: defaults, spaces: spaceSubstitution });
const onCommit = ({ commitHash, commitShortHash }: CommitParams) => ({ commit: commitHash, short: commitShortHash });
const namesOf = (remotes: readonly RemoteRef[] | undefined): string[] => (remotes ?? []).map((remote) => remote.name);
/** The remote a push starts from: the one given, else origin, else the first. */
const firstChoice = (names: readonly string[], given: string | undefined): string | undefined => given || (names.includes('origin') ? 'origin' : names[0]);

// --- On a commit ---

export function gitGraphShowAddTagDialog(params: CommitParams & { suggestedName?: string; remotes?: RemoteRef[] }): Promise<Outcome> {
  return showActionForm(addTagForm({ ...onCommit(params), ...asked(params), remotes: namesOf(params.remotes), suggested: params.suggestedName }), params);
}

export function gitGraphShowCreateBranchDialog(params: CommitParams): Promise<Outcome> {
  return showActionForm(createBranchForm({ ...onCommit(params), ...asked(params) }), params);
}

/** The detached-HEAD warning, unless "Always Accept" was ticked for this repository since the app started. */
export function gitGraphShowCheckoutCommitDialog(params: CommitParams): Promise<Outcome> {
  const key = gitGraphCheckoutAlwaysAcceptKey(params);
  if (gitGraphCheckoutAlwaysAccept.get(key)) return gitGraphRunDialogAction(params, 'checkoutCommit', { commit: params.commitHash });
  return showActionForm(checkoutCommitForm(onCommit(params)), params, (values) => {
    if (isOn(values, 'always')) gitGraphCheckoutAlwaysAccept.set(key, true);
  });
}

export function gitGraphShowCherryPickDialog(params: CommitParams & { parents?: ParentHash[] }): Promise<Outcome> {
  return showActionForm(cherryPickForm({ ...onCommit(params), ...asked(params), parents: params.parents }), params);
}

export function gitGraphShowRevertDialog(params: CommitParams & { parents?: ParentHash[] }): Promise<Outcome> {
  return showActionForm(revertForm({ ...onCommit(params), parents: params.parents }), params);
}

export function gitGraphShowDropCommitDialog(params: CommitParams): Promise<Outcome> {
  return showActionForm(dropCommitForm(onCommit(params)), params);
}

export function gitGraphShowResetToCommitDialog(params: CommitParams & { currentBranch?: string }): Promise<Outcome> {
  return showActionForm(resetToCommitForm({ ...onCommit(params), ...asked(params), into: params.currentBranch }), params);
}

export function gitGraphShowResetFileToRevisionDialog(params: CommitParams & { relativePath?: string }): Promise<Outcome> {
  return showActionForm(resetFileForm({ ...onCommit(params), path: params.relativePath }), params);
}

// --- Into the current branch: a commit, a local branch or the branch of a remote ---

export function gitGraphShowMergeDialog(params: DialogContext & { currentBranch?: string; ref?: string; refType?: string; remote?: string }): Promise<Outcome> {
  const { currentBranch: into, ref, refType, remote } = params;
  return showActionForm(mergeForm({ into, ref, refType, remote, ...asked(params) }), params);
}

export interface RebaseParams extends DialogContext {
  currentBranch?: string;
  upstream?: string;
  upstreamLabel?: string;
  upstreamRefType?: string;
  remote?: string;
  /** What shows the command of an interactive rebase: main opens a bare terminal, and no command is ever typed into it. */
  onInteractiveRebase?: (result: ActionResult) => void;
}

export function gitGraphShowRebaseDialog(params: RebaseParams): Promise<Outcome> {
  const { currentBranch: into, upstream: ref, upstreamRefType: refType, upstreamLabel: label, remote } = params;
  return showActionForm(rebaseForm({ into, ref, refType, label, remote, interactive: true, ...asked(params) }), params, (values, result) => {
    if (isOn(values, 'interactive')) params.onInteractiveRebase?.(result);
  });
}

// --- On the uncommitted changes and on a stash ---

export function gitGraphShowStashPushDialog(params: DialogContext): Promise<Outcome> {
  return showActionForm(stashPushForm(asked(params)), params);
}

export function gitGraphShowResetUncommittedDialog(params: DialogContext): Promise<Outcome> {
  return showActionForm(resetUncommittedForm(asked(params)), params);
}

export function gitGraphShowCleanUntrackedDialog(params: DialogContext): Promise<Outcome> {
  return showActionForm(cleanUntrackedForm(asked(params)), params);
}

interface StashParams extends DialogContext {
  stashRef?: string;
  stashLabel?: string;
}

export function gitGraphShowApplyStashDialog(params: StashParams): Promise<Outcome> {
  return showActionForm(restoreStashForm(false, { stashRef: params.stashRef, label: params.stashLabel, ...asked(params) }), params);
}

export function gitGraphShowPopStashDialog(params: StashParams): Promise<Outcome> {
  return showActionForm(restoreStashForm(true, { stashRef: params.stashRef, label: params.stashLabel, ...asked(params) }), params);
}

export function gitGraphShowStashCreateBranchDialog(params: StashParams): Promise<Outcome> {
  return showActionForm(stashBranchForm({ stashRef: params.stashRef, ...asked(params) }), params);
}

export function gitGraphShowDropStashDialog(params: StashParams): Promise<Outcome> {
  return showActionForm(dropStashForm({ stashRef: params.stashRef, label: params.stashLabel }), params);
}

// --- On a branch ---

export function gitGraphShowRenameBranchDialog(params: DialogContext & { oldName?: string }): Promise<Outcome> {
  return showActionForm(renameBranchForm({ oldName: params.oldName, ...asked(params) }), params);
}

export function gitGraphShowDeleteBranchDialog(params: DialogContext & { name?: string; remoteMatches?: RemoteRef[] }): Promise<Outcome> {
  return showActionForm(deleteBranchForm({ name: params.name, remotes: namesOf(params.remoteMatches), ...asked(params) }), params);
}

interface PushParams extends DialogContext {
  name?: string;
  remotes?: RemoteRef[];
  defaultRemote?: string;
}

export function gitGraphShowPushBranchDialog(params: PushParams): Promise<Outcome> {
  const remotes = namesOf(params.remotes);
  return showActionForm(pushBranchForm({ name: params.name, remotes, to: firstChoice(remotes, params.defaultRemote), ...asked(params) }), params);
}

export function gitGraphShowCheckoutRemoteBranchDialog(params: BranchOfRemoteParams): Promise<Outcome> {
  return showActionForm(checkoutRemoteBranchForm({ remote: params.remote, shortName: params.shortName, ...asked(params) }), params);
}

export function gitGraphShowDeleteRemoteBranchDialog(params: BranchOfRemoteParams): Promise<Outcome> {
  return showActionForm(deleteRemoteBranchForm({ remote: params.remote, shortName: params.shortName }), params);
}

export function gitGraphShowFetchIntoLocalBranchDialog(params: BranchOfRemoteParams & { localName?: string }): Promise<Outcome> {
  return showActionForm(fetchIntoLocalBranchForm({ remote: params.remote, shortName: params.shortName, localName: params.localName, ...asked(params) }), params);
}

export function gitGraphShowPullBranchDialog(params: BranchOfRemoteParams & { currentBranch?: string }): Promise<Outcome> {
  return showActionForm(pullBranchForm({ remote: params.remote, shortName: params.shortName, into: params.currentBranch, ...asked(params) }), params);
}

// --- On a tag ---

export function gitGraphShowDeleteTagDialog(params: DialogContext & { name?: string; remoteMatches?: RemoteRef[] }): Promise<Outcome> {
  return showActionForm(deleteTagForm({ name: params.name, remotes: namesOf(params.remoteMatches) }), params);
}

export function gitGraphShowPushTagDialog(params: PushParams): Promise<Outcome> {
  const remotes = namesOf(params.remotes);
  return showActionForm(pushTagForm({ name: params.name, remotes, to: firstChoice(remotes, params.defaultRemote) }), params);
}
