// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The local and remote branch dialogs (dialogs.ts has what every dialog takes).
import { escapeHtml } from '../../../ui/utils';
import {
  type DialogContext,
  type RemoteRef,
  type Outcome,
  gitGraphDefaultsFor,
  gitGraphSubstituteSpaces,
  gitGraphValidateRefName,
  gitGraphConfirmDestructive,
  gitGraphRunDialogAction,
  gitGraphRunDialogActionMulti,
  gitGraphFieldText,
  gitGraphFieldCheckbox,
  gitGraphFieldSelect,
  gitGraphFieldRemoteList,
  gitGraphOpenDialog,
  control,
  checkedValues,
  spaceModeOf,
  SQUASH_FORMATS,
} from './dialog-core';

// --- 5.13 Rename Branch... ---

export interface RenameBranchParams extends DialogContext {
  oldName?: string;
}

export function gitGraphShowRenameBranchDialog(params: RenameBranchParams): Promise<Outcome> {
  const spaceMode = spaceModeOf(params);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = gitGraphFieldText('gg-renamebranch-name', 'New Name', params.oldName || '');
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Rename Branch ${params.oldName || ''}`,
      bodyHtml,
      primaryLabel: 'Rename Branch',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
      focusSelector: '#gg-renamebranch-name',
    });
    async function submit() {
      const newName = gitGraphSubstituteSpaces(control(dialog, '#gg-renamebranch-name').value.trim(), spaceMode);
      const invalid = gitGraphValidateRefName(newName);
      if (invalid) {
        showError(invalid);
        return;
      }
      const result = await gitGraphRunDialogAction(params, 'renameBranch', { oldName: params.oldName, newName });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.14 Delete Branch... ---

export interface DeleteBranchParams extends DialogContext {
  name?: string;
  remoteMatches?: RemoteRef[];
}

export function gitGraphShowDeleteBranchDialog(params: DeleteBranchParams): Promise<Outcome> {
  const defaults = gitGraphDefaultsFor('deleteBranch', params.defaults);
  const remoteMatches = params.remoteMatches || [];
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `
      ${gitGraphFieldCheckbox('gg-deletebranch-force', 'Force Delete', defaults.forceDelete)}
      ${remoteMatches.length ? `<div class="gg-field gg-field-checkbox"><label><input type="checkbox" id="gg-deletebranch-alsoremote"> Also delete the branch on the remote(s) selected below</label></div>${gitGraphFieldRemoteList('gg-deletebranch', remoteMatches, [])}` : ''}
    `;
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Delete Branch ${params.name || ''}`,
      bodyHtml,
      primaryLabel: 'Delete Branch',
      primaryDanger: true,
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function attempt(forceDelete: boolean) {
      const alsoRemote = dialog.querySelector<HTMLInputElement>('#gg-deletebranch-alsoremote');
      const remotes = remoteMatches.length && alsoRemote && alsoRemote.checked ? checkedValues(dialog, '.gg-deletebranch-remote:checked') : [];
      return gitGraphRunDialogAction(params, 'deleteBranch', { name: params.name, forceDelete, deleteOnRemotes: remotes });
    }
    async function submit() {
      const forceDelete = control(dialog, '#gg-deletebranch-force').checked;
      let result = await attempt(forceDelete);
      if (result.error) {
        if (!forceDelete && /not fully merged/i.test(result.error) && (await gitGraphConfirmDestructive(`Branch "${params.name}" is not fully merged. Force delete anyway?`))) {
          result = await attempt(true);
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

// --- 5.15 Push Branch... ---

export interface PushBranchParams extends DialogContext {
  name?: string;
  remotes?: RemoteRef[];
  defaultRemote?: string;
}

export function gitGraphShowPushBranchDialog(params: PushBranchParams): Promise<Outcome> {
  const defaults = gitGraphDefaultsFor('pushBranch', params.defaults);
  const remotes = params.remotes || [];
  const fallbackRemote = (remotes.find((r) => r.name === 'origin') || remotes[0] || { name: undefined }).name;
  const defaultRemote = params.defaultRemote || fallbackRemote;
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `
      ${gitGraphFieldRemoteList('gg-pushbranch', remotes, defaultRemote ? [defaultRemote] : [])}
      ${gitGraphFieldCheckbox('gg-pushbranch-upstream', 'Set Upstream', defaults.setUpstream)}
      ${gitGraphFieldSelect(
        'gg-pushbranch-force',
        'Force',
        [
          { value: 'none', label: 'None' },
          { value: 'force', label: 'Force' },
          { value: 'lease', label: 'Force With Lease' },
        ],
        defaults.force,
      )}
    `;
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Push Branch ${params.name || ''}`,
      bodyHtml,
      primaryLabel: 'Push Branch',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const selected = checkedValues(dialog, '.gg-pushbranch-remote:checked');
      if (!selected.length) {
        showError('Select at least one remote.');
        return;
      }
      const setUpstream = control(dialog, '#gg-pushbranch-upstream').checked;
      const force = control(dialog, '#gg-pushbranch-force').value;
      const result = await gitGraphRunDialogActionMulti(
        params,
        'pushBranch',
        selected.map((remote) => ({ remotes: [remote], branch: params.name, setUpstream, force })),
      );
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.16 Checkout Branch... (remote branch) ---

export interface RemoteBranchParams extends DialogContext {
  remote?: string;
  shortName?: string;
}

export function gitGraphShowCheckoutRemoteBranchDialog(params: RemoteBranchParams): Promise<Outcome> {
  const spaceMode = spaceModeOf(params);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = gitGraphFieldText('gg-checkoutremote-name', 'Name', params.shortName || '');
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Checkout Branch ${params.remote || ''}/${params.shortName || ''}`,
      bodyHtml,
      primaryLabel: 'Checkout Branch',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
      focusSelector: '#gg-checkoutremote-name',
    });
    async function submit() {
      const name = gitGraphSubstituteSpaces(control(dialog, '#gg-checkoutremote-name').value.trim(), spaceMode);
      const invalid = gitGraphValidateRefName(name);
      if (invalid) {
        showError(invalid);
        return;
      }
      // The server decides, per name, whether this is a brand-new local branch
      // or an existing-name collision ("checkout the existing branch & pull
      // changes"): both paths share this one actionId.
      const result = await gitGraphRunDialogAction(params, 'checkoutRemoteBranch', { remote: params.remote, shortName: params.shortName, name });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.17 Delete Remote Branch... ---

export function gitGraphShowDeleteRemoteBranchDialog(params: RemoteBranchParams): Promise<Outcome> {
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `<p class="gg-dialog-warning">Delete branch ${escapeHtml(params.shortName || '')} on remote ${escapeHtml(params.remote || '')}?</p>`;
    const { close, showError } = gitGraphOpenDialog({
      title: 'Delete Remote Branch',
      bodyHtml,
      primaryLabel: 'Delete Branch',
      primaryDanger: true,
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const result = await gitGraphRunDialogAction(params, 'deleteRemoteBranch', { remote: params.remote, shortName: params.shortName });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.18 Fetch into Local Branch... ---

export interface FetchIntoLocalBranchParams extends RemoteBranchParams {
  localName?: string;
}

export function gitGraphShowFetchIntoLocalBranchDialog(params: FetchIntoLocalBranchParams): Promise<Outcome> {
  const defaults = gitGraphDefaultsFor('fetchIntoLocalBranch', params.defaults);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = gitGraphFieldCheckbox('gg-fetchlocal-force', 'Force Fetch', defaults.forceFetch);
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Fetch into Local Branch ${params.localName || ''}`,
      bodyHtml,
      primaryLabel: 'Fetch',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const forceFetch = control(dialog, '#gg-fetchlocal-force').checked;
      const result = await gitGraphRunDialogAction(params, 'fetchIntoLocalBranch', { remote: params.remote, shortName: params.shortName, localName: params.localName, forceFetch });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.19 Pull into current branch... (remote branch) ---

export interface PullBranchParams extends RemoteBranchParams {
  currentBranch?: string;
}

export function gitGraphShowPullBranchDialog(params: PullBranchParams): Promise<Outcome> {
  const defaults = gitGraphDefaultsFor('pullBranch', params.defaults);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `
      ${gitGraphFieldCheckbox('gg-pull-noff', 'Create a new commit even if fast-forward is possible', defaults.noFastForward)}
      ${gitGraphFieldCheckbox('gg-pull-squash', 'Squash Commits', defaults.squashCommits)}
      <div class="gg-pull-squashformat" hidden>${gitGraphFieldSelect('gg-pull-squashformat', 'Squash Message Format', SQUASH_FORMATS, defaults.squashMessageFormat)}</div>
    `;
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Pull into current branch${params.currentBranch ? ' ' + params.currentBranch : ''}`,
      bodyHtml,
      primaryLabel: 'Pull',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    const squashCheckbox = control(dialog, '#gg-pull-squash');
    const squashFormatBox = control(dialog, '.gg-pull-squashformat');
    function syncSquash() {
      squashFormatBox.hidden = !squashCheckbox.checked;
    }
    squashCheckbox.onchange = syncSquash;
    syncSquash();
    async function submit() {
      const noFastForward = control(dialog, '#gg-pull-noff').checked;
      const squash = squashCheckbox.checked;
      const squashMessageFormat = control(dialog, '#gg-pull-squashformat').value;
      const result = await gitGraphRunDialogAction(params, 'pullBranch', { remote: params.remote, shortName: params.shortName, noFastForward, squash, squashMessageFormat });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}
