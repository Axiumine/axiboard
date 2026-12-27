// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reset, clean and the stashes (dialogs.ts has what every dialog takes).
import { escapeHtml } from '../../../ui/utils';
import { type DialogContext, type Outcome, gitGraphDefaultsFor, gitGraphSubstituteSpaces, gitGraphValidateRefName, gitGraphConfirmDestructive, gitGraphRunDialogAction, gitGraphFieldText, gitGraphFieldCheckbox, gitGraphFieldSelect, gitGraphOpenDialog, control, spaceModeOf } from './dialog-core';

// --- 5.9 Reset current branch to this Commit... ---

export interface ResetToCommitParams extends DialogContext {
  commitHash?: string;
  currentBranch?: string;
}

export function gitGraphShowResetToCommitDialog(params: ResetToCommitParams): Promise<Outcome> {
  const defaults = gitGraphDefaultsFor('resetCurrentBranchToCommit', params.defaults);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = gitGraphFieldSelect(
      'gg-resettocommit-mode',
      'Mode',
      [
        { value: 'soft', label: 'Soft - Keep all changes, but reset head' },
        { value: 'mixed', label: 'Mixed - Keep working tree, but reset index' },
        { value: 'hard', label: 'Hard - Discard all changes' },
      ],
      defaults.mode,
    );
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Reset current branch${params.currentBranch ? ' ' + params.currentBranch : ''} to this commit`,
      bodyHtml,
      primaryLabel: 'Reset',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const mode = control(dialog, '#gg-resettocommit-mode').value;
      if (mode === 'hard' && !(await gitGraphConfirmDestructive('This discards all uncommitted and committed changes since this point. Continue?'))) return;
      const result = await gitGraphRunDialogAction(params, 'resetToCommit', { commit: params.commitHash, mode });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.10 Stash uncommitted changes... ---

export function gitGraphShowStashPushDialog(params: DialogContext): Promise<Outcome> {
  const defaults = gitGraphDefaultsFor('stashUncommittedChanges', params.defaults);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `${gitGraphFieldText('gg-stashpush-message', 'Message', '', 'Optional')}${gitGraphFieldCheckbox('gg-stashpush-untracked', 'Include Untracked', defaults.includeUntracked)}`;
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: 'Stash uncommitted changes',
      bodyHtml,
      primaryLabel: 'Stash Changes',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const message = control(dialog, '#gg-stashpush-message').value.trim();
      const includeUntracked = control(dialog, '#gg-stashpush-untracked').checked;
      const result = await gitGraphRunDialogAction(params, 'stashPush', { message, includeUntracked });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.11 Reset uncommitted changes... ---

export function gitGraphShowResetUncommittedDialog(params: DialogContext): Promise<Outcome> {
  const defaults = gitGraphDefaultsFor('resetUncommittedChanges', params.defaults);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = gitGraphFieldSelect(
      'gg-resetuncommitted-mode',
      'Mode',
      [
        { value: 'mixed', label: 'Mixed - Keep working tree, but reset index' },
        { value: 'hard', label: 'Hard - Discard all changes' },
      ],
      defaults.mode,
    );
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: 'Reset uncommitted changes',
      bodyHtml,
      primaryLabel: 'Reset',
      primaryDanger: true,
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const mode = control(dialog, '#gg-resetuncommitted-mode').value;
      if (mode === 'hard' && !(await gitGraphConfirmDestructive('This discards all uncommitted changes. Continue?'))) return;
      const result = await gitGraphRunDialogAction(params, 'resetUncommitted', { mode });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.12 Clean untracked files... ---

export function gitGraphShowCleanUntrackedDialog(params: DialogContext): Promise<Outcome> {
  const defaults = gitGraphDefaultsFor('cleanUntracked', params.defaults);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = gitGraphFieldCheckbox('gg-clean-dirs', 'Also remove directories', defaults.removeDirectories);
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: 'Clean untracked files',
      bodyHtml,
      primaryLabel: 'Clean',
      primaryDanger: true,
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      if (!(await gitGraphConfirmDestructive('This permanently deletes untracked files. Continue?'))) return;
      const removeDirectories = control(dialog, '#gg-clean-dirs').checked;
      const result = await gitGraphRunDialogAction(params, 'cleanUntracked', { removeDirectories });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.23 Apply Stash... ---

export interface StashParams extends DialogContext {
  stashRef?: string;
  stashLabel?: string;
}

export function gitGraphShowApplyStashDialog(params: StashParams): Promise<Outcome> {
  const defaults = gitGraphDefaultsFor('applyStash', params.defaults);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = gitGraphFieldCheckbox('gg-applystash-index', 'Reinstate Index', defaults.reinstateIndex);
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Apply Stash${params.stashLabel ? ' "' + params.stashLabel + '"' : ''}`,
      bodyHtml,
      primaryLabel: 'Apply Stash',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const reinstateIndex = control(dialog, '#gg-applystash-index').checked;
      const result = await gitGraphRunDialogAction(params, 'stashApply', { stashRef: params.stashRef, reinstateIndex });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.24 Create Branch from Stash... ---

export function gitGraphShowStashCreateBranchDialog(params: StashParams): Promise<Outcome> {
  const spaceMode = spaceModeOf(params);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = gitGraphFieldText('gg-stashbranch-name', 'Branch Name', '');
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: 'Create Branch from Stash',
      bodyHtml,
      primaryLabel: 'Create Branch',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
      focusSelector: '#gg-stashbranch-name',
    });
    async function submit() {
      const name = gitGraphSubstituteSpaces(control(dialog, '#gg-stashbranch-name').value.trim(), spaceMode);
      const invalid = gitGraphValidateRefName(name);
      if (invalid) {
        showError(invalid);
        return;
      }
      const result = await gitGraphRunDialogAction(params, 'stashCreateBranch', { name, stashRef: params.stashRef });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.25 Pop Stash... ---

export function gitGraphShowPopStashDialog(params: StashParams): Promise<Outcome> {
  const defaults = gitGraphDefaultsFor('popStash', params.defaults);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = gitGraphFieldCheckbox('gg-popstash-index', 'Reinstate Index', defaults.reinstateIndex);
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Pop Stash${params.stashLabel ? ' "' + params.stashLabel + '"' : ''}`,
      bodyHtml,
      primaryLabel: 'Pop Stash',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const reinstateIndex = control(dialog, '#gg-popstash-index').checked;
      const result = await gitGraphRunDialogAction(params, 'stashPop', { stashRef: params.stashRef, reinstateIndex });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.26 Drop Stash... ---

export function gitGraphShowDropStashDialog(params: StashParams): Promise<Outcome> {
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `<p class="gg-dialog-warning">Drop stash${params.stashLabel ? ' "' + escapeHtml(params.stashLabel) + '"' : ''}? This cannot be undone.</p>`;
    const { close, showError } = gitGraphOpenDialog({
      title: 'Drop Stash',
      bodyHtml,
      primaryLabel: 'Drop',
      primaryDanger: true,
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const result = await gitGraphRunDialogAction(params, 'stashDrop', { stashRef: params.stashRef });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}
