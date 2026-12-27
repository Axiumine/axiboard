// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Repository Settings widget's dialogs that call git: remotes and user details.
import { escapeHtml } from '../../../ui/utils';
import { type DialogContext, type RemoteRef, type Outcome, gitGraphDefaultsFor, gitGraphValidateRemoteName, gitGraphRunDialogAction, gitGraphFieldText, gitGraphFieldCheckbox, gitGraphOpenDialog, control } from './dialog-core';

// --- Repository Settings Widget: Remotes management ---
//
// All four take `ctx` (the same shared projectId/folderPath/refresh/defaults
// object documented at the top of dialogs.ts) plus, where there's a target,
// the specific remote `{name, url, pushUrl}` the Settings drawer's Remotes
// list row was already showing (no separate read call from in here: the
// caller already has the full remote list loaded to render that row).

export function gitGraphShowAddRemoteDialog(ctx: DialogContext): Promise<Outcome> {
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `
      ${gitGraphFieldText('gg-addremote-name', 'Name', '', 'origin')}
      ${gitGraphFieldText('gg-addremote-url', 'URL', '', 'https://example.com/user/repo.git')}
    `;
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: 'Add Remote',
      bodyHtml,
      primaryLabel: 'Add Remote',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
      focusSelector: '#gg-addremote-name',
    });
    async function submit() {
      const name = control(dialog, '#gg-addremote-name').value.trim();
      const url = control(dialog, '#gg-addremote-url').value.trim();
      const invalidName = gitGraphValidateRemoteName(name);
      if (invalidName) {
        showError(invalidName);
        return;
      }
      if (!url) {
        showError('URL is required.');
        return;
      }
      const result = await gitGraphRunDialogAction(ctx, 'addRemote', { name, url });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

export function gitGraphShowEditRemoteDialog(ctx: DialogContext, remote?: RemoteRef | null): Promise<Outcome> {
  const current: Partial<RemoteRef> = remote || {};
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `
      ${gitGraphFieldText('gg-editremote-name', 'Name', current.name || '')}
      ${gitGraphFieldText('gg-editremote-url', 'URL', current.url || '')}
    `;
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Edit Remote ${current.name || ''}`,
      bodyHtml,
      primaryLabel: 'Save',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
      focusSelector: '#gg-editremote-name',
    });
    async function submit() {
      const newName = control(dialog, '#gg-editremote-name').value.trim();
      const url = control(dialog, '#gg-editremote-url').value.trim();
      const invalidName = gitGraphValidateRemoteName(newName);
      if (invalidName) {
        showError(invalidName);
        return;
      }
      if (!url) {
        showError('URL is required.');
        return;
      }
      const result = await gitGraphRunDialogAction(ctx, 'editRemote', { oldName: current.name, newName, url });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

export function gitGraphShowDeleteRemoteDialog(ctx: DialogContext, remote?: RemoteRef | null): Promise<Outcome> {
  const current: Partial<RemoteRef> = remote || {};
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `<p class="gg-dialog-warning">Delete remote "${escapeHtml(current.name || '')}"? This does not delete the remote repository itself, only this local reference to it.</p>`;
    const { close, showError } = gitGraphOpenDialog({
      title: 'Delete Remote',
      bodyHtml,
      primaryLabel: 'Delete Remote',
      primaryDanger: true,
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const result = await gitGraphRunDialogAction(ctx, 'deleteRemote', { name: current.name });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

/**
 * Per-remote Fetch, with Prune / Prune Tags: distinct from the control bar's
 * "Fetch from Remote(s)" (fetchAllRemotes), which this file doesn't dialog for.
 */
export function gitGraphShowFetchRemoteDialog(ctx: DialogContext, remote?: RemoteRef | null): Promise<Outcome> {
  const current: Partial<RemoteRef> = remote || {};
  const defaults = gitGraphDefaultsFor('fetchRemote', ctx.defaults);
  return new Promise<Outcome>((resolve) => {
    const bodyHtml = `
      ${gitGraphFieldCheckbox('gg-fetchremote-prune', 'Prune', defaults.prune)}
      ${gitGraphFieldCheckbox('gg-fetchremote-prunetags', 'Prune Tags', defaults.pruneTags)}
    `;
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: `Fetch Remote ${current.name || ''}`,
      bodyHtml,
      primaryLabel: 'Fetch',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
    });
    async function submit() {
      const prune = control(dialog, '#gg-fetchremote-prune').checked;
      const pruneTags = control(dialog, '#gg-fetchremote-prunetags').checked;
      const result = await gitGraphRunDialogAction(ctx, 'fetchRemote', { remote: current.name, prune, pruneTags });
      if (result.error) {
        showError(result.error);
        return;
      }
      close();
      resolve(result);
    }
  });
}

// --- Repository Settings Widget: User Details ---
//
// `current` is { local: {name, email}, global: {name, email} }, each a
// string or null, read separately per scope (git.js's userDetails(), never
// merged) so this dialog can tell "no local override" from "local override
// happens to match global" and show the inherited value as a placeholder
// rather than baking it into the local field's actual value.

export interface UserDetailsScope {
  name?: string | null;
  email?: string | null;
}
export interface UserDetails {
  local?: UserDetailsScope | null;
  global?: UserDetailsScope | null;
}

/**
 * Decides what (if anything) a scope's setUserDetails call should receive
 * for one field, given that scope's existing value and the field's current
 * (trimmed) text: unchanged text is left untouched (undefined, so the
 * caller omits the key entirely: setUserDetails treats an absent key as
 * "leave alone"), a cleared real override becomes an explicit unset (null),
 * and new/changed text is passed through as-is.
 */
export function gitGraphDiffUserDetailsField(existingValue: string | null | undefined, nextText: string): string | null | undefined {
  const existingText = existingValue || '';
  if (nextText === existingText) return undefined;
  if (nextText === '') return null;
  return nextText;
}

/** What one scope's setUserDetails call takes: only the fields the dialog changed. */
function changedUserDetails(dialog: HTMLElement, scope: 'local' | 'global', existing: UserDetailsScope): UserDetailsScope {
  const changed: UserDetailsScope = {};
  const name = gitGraphDiffUserDetailsField(existing.name, control(dialog, `#gg-userdetails-${scope}-name`).value.trim());
  if (name !== undefined) changed.name = name;
  const email = gitGraphDiffUserDetailsField(existing.email, control(dialog, `#gg-userdetails-${scope}-email`).value.trim());
  if (email !== undefined) changed.email = email;
  return changed;
}

/** The two scopes' name and email, the local ones hinting what the global ones say. */
function userDetailsBody(local: UserDetailsScope, globalDetails: UserDetailsScope): string {
  return `
      <div class="gg-userdetails-section">
        <div class="gg-field-label">Local (this repository)</div>
        ${gitGraphFieldText('gg-userdetails-local-name', 'Name', local.name || '', globalDetails.name || '')}
        ${gitGraphFieldText('gg-userdetails-local-email', 'Email', local.email || '', globalDetails.email || '')}
      </div>
      <div class="gg-userdetails-section">
        <div class="gg-field-label">Global (every repository)</div>
        ${gitGraphFieldText('gg-userdetails-global-name', 'Name', globalDetails.name || '')}
        ${gitGraphFieldText('gg-userdetails-global-email', 'Email', globalDetails.email || '')}
      </div>
    `;
}

export function gitGraphShowUserDetailsDialog(ctx: DialogContext, current?: UserDetails | null): Promise<Outcome> {
  const existing = current || {};
  const local = existing.local || {};
  const globalDetails = existing.global || {};
  return new Promise<Outcome>((resolve) => {
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: 'User Details',
      bodyHtml: userDetailsBody(local, globalDetails),
      primaryLabel: 'Save',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
      focusSelector: '#gg-userdetails-local-name',
    });
    async function submit() {
      const localParams = changedUserDetails(dialog, 'local', local);
      const globalParams = changedUserDetails(dialog, 'global', globalDetails);

      if (!Object.keys(localParams).length && !Object.keys(globalParams).length) {
        close();
        resolve(null);
        return;
      }

      if (Object.keys(localParams).length) {
        const result = await gitGraphRunDialogAction(ctx, 'setUserDetails', { global: false, ...localParams });
        if (result.error) {
          showError(result.error);
          return;
        }
      }
      if (Object.keys(globalParams).length) {
        const result = await gitGraphRunDialogAction(ctx, 'setUserDetails', { global: true, ...globalParams });
        if (result.error) {
          showError(result.error);
          return;
        }
      }
      close();
      resolve({ ok: true });
    }
  });
}
