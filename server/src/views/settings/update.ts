// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Application › Updates: the version in use, where an update is, and what can be pressed.
import { MANUAL_HINT, RESTART, UPDATE_LABELS, updateActions, updateLine, updatePages, type UpdateAction, type UpdateState } from '@axiboard/shared/update-text';
import type { SaveNote } from '@axiboard/shared/settings-fields';
import type { Dialogs } from '../../ui/contract';
import type { Link } from '../../link/link';
import type { SettingRow } from './rows';
import { noted } from './store';

/** The engine sends no event while it downloads: it is read again. */
export const UPDATE_READ_EVERY_MS = 2000;

export interface UpdateData {
  readonly state: UpdateState;
  readonly version: string | null;
}

export async function readVersion(link: Link): Promise<string | null> {
  const version = await link.request('get-app-version');
  return typeof version === 'string' ? version : null;
}

/** null when the engine does not offer its updates. */
export async function readUpdate(link: Link): Promise<UpdateData | null> {
  if (!link.has('updater-state')) return null;
  const [state, version] = await Promise.all([link.request('updater-state'), readVersion(link)]);
  return { state, version };
}

const row = (id: string, title: string, rest: Pick<SettingRow, 'kind' | 'value' | 'help' | 'action'>): SettingRow => ({ id, tab: 'application', section: 'Updates', title, ...rest });

export function updateRows({ state, version }: UpdateData): SettingRow[] {
  const help = state.mode === 'manual' ? MANUAL_HINT : '';
  return [
    row('update-version', 'Version', { kind: 'info', value: updateLine(version, state), help }),
    ...updateActions(state).map((action) => row(`update-${action}`, UPDATE_LABELS[action], { kind: 'action', value: '', help: '', action })),
    ...updatePages(state).map(({ label, url }) => row(`update-page:${url}`, label, { kind: 'info', value: url, help: '' })),
  ];
}

/** Presses an action. A restart asks first; null when the user says no. */
export async function runUpdate(action: UpdateAction, link: Link, dialogs: Dialogs): Promise<SaveNote | null> {
  if (action === 'check') return noted(() => link.request('updater-check'));
  if (action === 'download') return noted(() => link.request('updater-download'));
  if (!(await dialogs.confirm({ ...RESTART, danger: true }))) return null;
  return noted(() => link.request('updater-install', true));
}
