// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs on one commit, and on one file at a commit (dialogs.ts has what every dialog takes).
import { escapeHtml } from '../../../ui/utils';
import {
  type DialogContext,
  type ParentHash,
  type Outcome,
  gitGraphDefaultsFor,
  gitGraphCheckoutAlwaysAccept,
  gitGraphCheckoutAlwaysAcceptKey,
  gitGraphSubstituteSpaces,
  gitGraphValidateRefName,
  gitGraphConfirmDestructive,
  gitGraphRunDialogAction,
  gitGraphFieldText,
  gitGraphFieldCheckbox,
  gitGraphFieldSelect,
  gitGraphOpenDialog,
  control,
  spaceModeOf,
  parentOptions,
} from './dialog-core';

// --- 5.2 Create Branch... (from a commit) ---

export interface CreateBranchParams extends DialogContext {
  commitHash?: string;
}

export function gitGraphShowCreateBranchDialog(params: CreateBranchParams): Promise<Outcome> {
  const defaults = gitGraphDefaultsFor('createBranch', params.defaults);
  const spaceMode = spaceModeOf(params);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `${gitGraphFieldText('gg-createbranch-name', 'Name', '')}${gitGraphFieldCheckbox('gg-createbranch-checkout', 'Check out', defaults.checkOut)}`;
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: 'Create Branch',
      bodyHtml,
      primaryLabel: 'Create Branch',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
      focusSelector: '#gg-createbranch-name',
    });
    async function createBranch(name: string, checkOut: boolean) {
      return gitGraphRunDialogAction(params, 'createBranch', { name, commit: params.commitHash, checkOut });
    }
    async function submit() {
      const name = gitGraphSubstituteSpaces(control(dialog, '#gg-createbranch-name').value.trim(), spaceMode);
      const invalid = gitGraphValidateRefName(name);
      if (invalid) {
        showError(invalid);
        return;
      }
      const checkOut = control(dialog, '#gg-createbranch-checkout').checked;
      let result = await createBranch(name, checkOut);
      if (result.error) {
        if (/already exists/i.test(result.error) && (await gitGraphConfirmDestructive(`A branch named "${name}" already exists. Replace it?`))) {
          const del = await gitGraphRunDialogAction(params, 'deleteBranch', { name, forceDelete: true, remotes: [] });
          if (del.error) {
            showError(del.error);
            return;
          }
          result = await createBranch(name, checkOut);
          if (result.error) {
            showError(result.error);
            return;
          }
        } else {
          showError(result.error);
          return;
        }
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.3 Checkout... (commit): detached-HEAD warning + session "Always Accept" ---

export interface CheckoutCommitParams extends DialogContext {
  commitHash?: string;
  commitShortHash?: string;
}

export function gitGraphShowCheckoutCommitDialog(params: CheckoutCommitParams): Promise<Outcome> {
  const key = gitGraphCheckoutAlwaysAcceptKey(params);
  if (gitGraphCheckoutAlwaysAccept.get(key)) return gitGraphRunDialogAction(params, 'checkoutCommit', { commit: params.commitHash });
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `
      <p class="gg-dialog-warning">Checking out a specific commit leaves the repository in a detached HEAD state.</p>
      ${gitGraphFieldCheckbox('gg-checkoutcommit-always', 'Always Accept (skip this confirmation for the rest of the session)', false)}
    `;
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Checkout Commit ${params.commitShortHash || ''}`,
      bodyHtml,
      primaryLabel: 'Checkout Commit',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const alwaysAccept = control(dialog, '#gg-checkoutcommit-always').checked;
      const result = await gitGraphRunDialogAction(params, 'checkoutCommit', { commit: params.commitHash });
      if (result.error) {
        showError(result.error);
        return;
      }
      if (alwaysAccept) gitGraphCheckoutAlwaysAccept.set(key, true);
      close();
      resolve(result);
    }
  });
}

// --- 5.4 Cherry Pick... (commit) ---

export interface CherryPickParams extends DialogContext {
  commitHash?: string;
  commitShortHash?: string;
  parents?: ParentHash[];
}

export function gitGraphShowCherryPickDialog(params: CherryPickParams): Promise<Outcome> {
  const defaults = gitGraphDefaultsFor('cherryPick', params.defaults);
  const parents = params.parents || [];
  const isMerge = parents.length >= 2;
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `
      ${isMerge ? gitGraphFieldSelect('gg-cherrypick-parent', 'Parent', parentOptions(parents), '1') : ''}
      ${gitGraphFieldCheckbox('gg-cherrypick-nocommit', 'No Commit', defaults.noCommit)}
      ${gitGraphFieldCheckbox('gg-cherrypick-recordorigin', 'Record Origin', defaults.recordOrigin)}
    `;
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Cherry Pick Commit ${params.commitShortHash || ''}`,
      bodyHtml,
      primaryLabel: 'Cherry Pick',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const parent = isMerge ? Number(control(dialog, '#gg-cherrypick-parent').value) : undefined;
      const noCommit = control(dialog, '#gg-cherrypick-nocommit').checked;
      const recordOrigin = control(dialog, '#gg-cherrypick-recordorigin').checked;
      const result = await gitGraphRunDialogAction(params, 'cherryPick', { commit: params.commitHash, noCommit, recordOrigin, parent });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.5 Revert... (commit) ---

export function gitGraphShowRevertDialog(params: CherryPickParams): Promise<Outcome> {
  const parents = params.parents || [];
  const isMerge = parents.length >= 2;
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = isMerge ? gitGraphFieldSelect('gg-revert-parent', 'Parent', parentOptions(parents), '1') : '<p class="gg-dialog-hint">Reverts this commit on top of the current branch.</p>';
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Revert Commit ${params.commitShortHash || ''}`,
      bodyHtml,
      primaryLabel: 'Revert',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const parent = isMerge ? Number(control(dialog, '#gg-revert-parent').value) : undefined;
      const result = await gitGraphRunDialogAction(params, 'revert', { commit: params.commitHash, parent });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.6 Drop... (commit) ---

export function gitGraphShowDropCommitDialog(params: CheckoutCommitParams): Promise<Outcome> {
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `<p class="gg-dialog-warning">Are you sure you want to drop commit ${escapeHtml(params.commitShortHash || '')}? This cannot be undone.</p>`;
    const { close, showError } = gitGraphOpenDialog({
      title: 'Drop Commit',
      bodyHtml,
      primaryLabel: 'Drop',
      primaryDanger: true,
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const result = await gitGraphRunDialogAction(params, 'dropCommit', { commit: params.commitHash });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- Bonus: Reset File to this Revision... (needed by the commit-details
// file menu, not one of the context-menu-action dialogs above) ---

export interface ResetFileParams extends DialogContext {
  commitHash?: string;
  commitShortHash?: string;
  relativePath?: string;
}

export function gitGraphShowResetFileToRevisionDialog(params: ResetFileParams): Promise<Outcome> {
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `<p class="gg-dialog-warning">Reset "${escapeHtml(params.relativePath || '')}" in the working tree to its content at ${escapeHtml(params.commitShortHash || params.commitHash || '')}? Uncommitted changes to this file will be lost.</p>`;
    const { close, showError } = gitGraphOpenDialog({
      title: 'Reset File to this Revision',
      bodyHtml,
      primaryLabel: 'Reset File',
      primaryDanger: true,
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const result = await gitGraphRunDialogAction(params, 'resetFileToRevision', { commit: params.commitHash, relPath: params.relativePath });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}
