// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Merge into and rebase the current branch (dialogs.ts has what every dialog takes).
import { type ActionResult, type DialogContext, type Outcome, gitGraphDefaultsFor, gitGraphRunDialogAction, gitGraphFieldCheckbox, gitGraphFieldSelect, gitGraphOpenDialog, control, SQUASH_FORMATS } from './dialog-core';

// --- 5.7 Merge into current branch... (commit / local branch / remote branch) ---

export interface MergeParams extends DialogContext {
  currentBranch?: string;
  ref?: string;
  refType?: string;
  remote?: string;
}

export function gitGraphShowMergeDialog(params: MergeParams): Promise<Outcome> {
  const defaults = gitGraphDefaultsFor('merge', params.defaults);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `
      ${gitGraphFieldCheckbox('gg-merge-noff', 'Create a new commit even if fast-forward is possible', defaults.noFastForward)}
      ${gitGraphFieldCheckbox('gg-merge-squash', 'Squash Commits', defaults.squashCommits)}
      ${gitGraphFieldCheckbox('gg-merge-nocommit', 'No Commit', defaults.noCommit)}
      <div class="gg-merge-squashformat" hidden>${gitGraphFieldSelect('gg-merge-squashformat', 'Squash Message Format', SQUASH_FORMATS, defaults.squashMessageFormat)}</div>
    `;
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Merge into current branch${params.currentBranch ? ' ' + params.currentBranch : ''}`,
      bodyHtml,
      primaryLabel: 'Merge',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    const squashCheckbox = control(dialog, '#gg-merge-squash');
    const squashFormatBox = control(dialog, '.gg-merge-squashformat');
    function syncSquash() {
      squashFormatBox.hidden = !squashCheckbox.checked;
    }
    squashCheckbox.onchange = syncSquash;
    syncSquash();
    async function submit() {
      const noFastForward = control(dialog, '#gg-merge-noff').checked;
      const squash = squashCheckbox.checked;
      const noCommit = control(dialog, '#gg-merge-nocommit').checked;
      const squashMessageFormat = control(dialog, '#gg-merge-squashformat').value;
      const result = await gitGraphRunDialogAction(params, 'merge', { ref: params.ref, refType: params.refType, remote: params.remote, noFastForward, squash, noCommit, squashMessageFormat });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.8 Rebase current branch on Branch... / ...on this Commit... ---

export interface RebaseParams extends DialogContext {
  currentBranch?: string;
  upstream?: string;
  upstreamLabel?: string;
  upstreamRefType?: string;
  remote?: string;
  onInteractiveRebase?: (result: ActionResult) => void;
}

export function gitGraphShowRebaseDialog(params: RebaseParams): Promise<Outcome> {
  const defaults = gitGraphDefaultsFor('rebase', params.defaults);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `
      ${gitGraphFieldCheckbox('gg-rebase-ignoredate', 'Ignore Date (non-interactive rebase only)', defaults.ignoreDate)}
      ${gitGraphFieldCheckbox('gg-rebase-interactive', 'Launch Interactive Rebase in new Terminal', defaults.launchInteractiveRebase)}
    `;
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Rebase current branch${params.currentBranch ? ' ' + params.currentBranch : ''} on ${params.upstreamLabel || params.upstream || ''}`,
      bodyHtml,
      primaryLabel: 'Rebase',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const interactive = control(dialog, '#gg-rebase-interactive').checked;
      if (interactive) {
        // rebaseInteractive: no renderer-built ref/command string is ever typed
        // into a shell or PTY: main opens a bare terminal and shows the exact
        // `git rebase -i <upstream>` text read-only, with a Copy Command button.
        const result = await gitGraphRunDialogAction(params, 'rebaseInteractive', { upstream: params.upstream, refType: params.upstreamRefType, remote: params.remote });
        if (result.error) {
          showError(result.error);
          return;
        }
        close();
        if (typeof params.onInteractiveRebase === 'function') params.onInteractiveRebase(result);
        resolve(result);
        return;
      }
      const ignoreDate = control(dialog, '#gg-rebase-ignoredate').checked;
      const result = await gitGraphRunDialogAction(params, 'rebase', { upstream: params.upstream, refType: params.upstreamRefType, remote: params.remote, ignoreDate });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}
