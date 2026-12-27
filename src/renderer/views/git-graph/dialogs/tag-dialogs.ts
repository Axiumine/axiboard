// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tag dialogs of the Git Graph (dialogs.ts has what every dialog takes).
import { escapeHtml } from '../../../ui/utils';
import {
  type ActionResult,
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
  gitGraphFieldTextarea,
  gitGraphFieldCheckbox,
  gitGraphFieldSelect,
  gitGraphFieldRemoteList,
  gitGraphOpenDialog,
  control,
  checkedValues,
  spaceModeOf,
} from './dialog-core';
import type { PushBranchParams } from './branch-dialogs';

// --- 5.1 Add Tag... (commit) ---

export interface AddTagParams extends DialogContext {
  commitHash?: string;
  commitShortHash?: string;
  suggestedName?: string;
  remotes?: RemoteRef[];
}

/** The fields of Add Tag; the remote picker is there only when there is more than one remote. */
function addTagBody(params: AddTagParams, remotes: RemoteRef[]): string {
  const defaults = gitGraphDefaultsFor('addTag', params.defaults);
  const picker = () =>
    gitGraphFieldRemoteList(
      'gg-addtag',
      remotes,
      remotes.map((r) => r.name),
    );
  return `
      ${gitGraphFieldText('gg-addtag-name', 'Name', params.suggestedName || '')}
      ${gitGraphFieldSelect(
        'gg-addtag-type',
        'Type',
        [
          { value: 'annotated', label: 'Annotated' },
          { value: 'lightweight', label: 'Lightweight' },
        ],
        defaults.type,
      )}
      ${gitGraphFieldTextarea('gg-addtag-message', 'Message', '', 'Optional')}
      ${gitGraphFieldCheckbox('gg-addtag-push', 'Push to remote', defaults.pushToRemote)}
      ${remotes.length > 1 ? '<div class="gg-addtag-remotes" hidden>' + picker() + '</div>' : ''}
    `;
}

/** Pushes the new tag to the remotes ticked in the dialog, or to the only one: git's error, if it has one. */
async function pushNewTag(params: AddTagParams, dialog: HTMLElement, name: string, remotes: RemoteRef[]): Promise<string | undefined> {
  const selected = remotes.length > 1 ? checkedValues(dialog, '.gg-addtag-remote:checked') : remotes.map((r) => r.name);
  if (!selected.length) return undefined;
  const pushResult = await gitGraphRunDialogActionMulti(
    params,
    'pushTag',
    selected.map((remote) => ({ tagName: name, remotes: [remote] })),
  );
  return pushResult.error;
}

/** Makes the tag, replacing one of the same name if the user says so. Null once git's error is shown. */
async function createOrReplaceTag(params: AddTagParams, name: string, create: () => Promise<ActionResult>, showError: (message: string) => void): Promise<ActionResult | null> {
  const result = await create();
  if (!result.error) return result;
  if (!/already exists/i.test(result.error) || !(await gitGraphConfirmDestructive(`A tag named "${name}" already exists. Replace it?`))) {
    showError(result.error);
    return null;
  }
  const del = await gitGraphRunDialogAction(params, 'deleteTag', { name, remotes: [] });
  if (del.error) {
    showError(del.error);
    return null;
  }
  const again = await create();
  if (again.error) {
    showError(again.error);
    return null;
  }
  return again;
}

/** The dialog's fields that follow each other: the message only for an annotated tag, the remotes only when it is pushed. */
function wireAddTagFields(dialog: HTMLElement) {
  const typeSelect = control(dialog, '#gg-addtag-type');
  const messageField = control(dialog, '#gg-addtag-message');
  const pushCheckbox = control(dialog, '#gg-addtag-push');
  const remotesBox = dialog.querySelector<HTMLElement>('.gg-addtag-remotes');
  function syncType() {
    messageField.disabled = typeSelect.value !== 'annotated';
  }
  function syncPush() {
    if (remotesBox) remotesBox.hidden = !pushCheckbox.checked;
  }
  typeSelect.onchange = syncType;
  syncType();
  pushCheckbox.onchange = syncPush;
  syncPush();
  return { typeSelect, messageField, pushCheckbox };
}

export function gitGraphShowAddTagDialog(params: AddTagParams): Promise<Outcome> {
  const spaceMode = spaceModeOf(params);
  const remotes = params.remotes || [];
  return new Promise<Outcome>((resolve) => {
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Add tag to commit ${params.commitShortHash || ''}`,
      bodyHtml: addTagBody(params, remotes),
      primaryLabel: 'Add Tag',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
      focusSelector: '#gg-addtag-name',
    });
    const { typeSelect, messageField, pushCheckbox } = wireAddTagFields(dialog);

    async function createTag(name: string) {
      return gitGraphRunDialogAction(params, 'addTag', { name, commit: params.commitHash, type: typeSelect.value, message: messageField.value });
    }
    // The tag this dialog has already made when only its push failed: a
    // retry pushes it again instead of asking to replace it.
    let created: { name: string; result: ActionResult } | null = null;
    async function submit() {
      const name = gitGraphSubstituteSpaces(control(dialog, '#gg-addtag-name').value.trim(), spaceMode);
      const invalid = gitGraphValidateRefName(name);
      if (invalid) {
        showError(invalid);
        return;
      }
      const result = created && created.name === name ? created.result : await createOrReplaceTag(params, name, () => createTag(name), showError);
      if (!result) return;
      created = { name, result };
      if (pushCheckbox.checked && remotes.length) {
        const pushError = await pushNewTag(params, dialog, name, remotes);
        if (pushError) {
          showError(`The tag ${name} was created, but pushing it failed:\n${pushError}`);
          return;
        }
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.20 View Details (annotated tag): read-only ---

export interface TagDetails {
  name?: string;
  tagger?: string;
  email?: string;
  date?: string;
  objectHash?: string;
  commitHash?: string;
  message?: string;
}

export function gitGraphShowTagDetailsDialog(params: DialogContext & { tag?: TagDetails }): Promise<null> {
  const tag = params.tag || {};
  return new Promise<null>((resolve) => {
    const bodyHtml = `
      <div class="gg-detail-row"><span class="gg-detail-label">Tag Name</span><span>${escapeHtml(tag.name || '')}</span></div>
      <div class="gg-detail-row"><span class="gg-detail-label">Tagger</span><span>${escapeHtml(tag.tagger || '')}${tag.email ? ` &lt;${escapeHtml(tag.email)}&gt;` : ''}</span></div>
      <div class="gg-detail-row"><span class="gg-detail-label">Date</span><span>${escapeHtml(tag.date || '')}</span></div>
      <div class="gg-detail-row"><span class="gg-detail-label">Object Hash</span><span class="gg-mono">${escapeHtml(tag.objectHash || '')}</span></div>
      <div class="gg-detail-row"><span class="gg-detail-label">Commit Hash</span><span class="gg-mono">${escapeHtml(tag.commitHash || '')}</span></div>
      <div class="gg-detail-message">${escapeHtml(tag.message || '')}</div>
    `;
    const { close } = gitGraphOpenDialog({
      title: `Tag ${tag.name || ''}`,
      bodyHtml,
      primaryLabel: 'Close',
      singleButton: true,
      onCancel: () => resolve(null),
      onSubmit: () => {
        close();
        resolve(null);
      },
    });
  });
}

// --- 5.21 Delete Tag... ---

export interface DeleteTagParams extends DialogContext {
  name?: string;
  remoteMatches?: RemoteRef[];
}

export function gitGraphShowDeleteTagDialog(params: DeleteTagParams): Promise<Outcome> {
  const remoteMatches = params.remoteMatches || [];
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `
      <p class="gg-dialog-warning">Delete tag ${escapeHtml(params.name || '')}?</p>
      ${remoteMatches.length ? `<div class="gg-field gg-field-checkbox"><label><input type="checkbox" id="gg-deletetag-alsoremote"> Also delete this tag on the remote(s) selected below</label></div>${gitGraphFieldRemoteList('gg-deletetag', remoteMatches, [])}` : ''}
    `;
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: 'Delete Tag',
      bodyHtml,
      primaryLabel: 'Delete Tag',
      primaryDanger: true,
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const alsoRemote = dialog.querySelector<HTMLInputElement>('#gg-deletetag-alsoremote');
      const remotes = remoteMatches.length && alsoRemote && alsoRemote.checked ? checkedValues(dialog, '.gg-deletetag-remote:checked') : [];
      const result = await gitGraphRunDialogAction(params, 'deleteTag', { name: params.name, deleteOnRemotes: remotes });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- 5.22 Push Tag... ---

export function gitGraphShowPushTagDialog(params: PushBranchParams): Promise<Outcome> {
  const remotes = params.remotes || [];
  const fallbackRemote = (remotes.find((r) => r.name === 'origin') || remotes[0] || { name: undefined }).name;
  const defaultRemote = params.defaultRemote || fallbackRemote;
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = gitGraphFieldRemoteList('gg-pushtag', remotes, defaultRemote ? [defaultRemote] : []);
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Push Tag ${params.name || ''}`,
      bodyHtml,
      primaryLabel: 'Push Tag',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const selected = checkedValues(dialog, '.gg-pushtag-remote:checked');
      if (!selected.length) {
        showError('Select at least one remote.');
        return;
      }
      const result = await gitGraphRunDialogActionMulti(
        params,
        'pushTag',
        selected.map((remote) => ({ tagName: params.name, remotes: [remote] })),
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
