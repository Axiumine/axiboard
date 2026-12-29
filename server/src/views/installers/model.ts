// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the installers list, what an entry shows and what can be done with it.
import { canRun, type CatalogSessionState } from '@axiboard/shared/command-catalog-model';
import { categoriesOf, filterInstallers, isInstalled, isInstalling, runDetail, runWords } from '@axiboard/shared/installers-text';
import type { DeviceInstaller, DeviceInstallerRun } from '@axiboard/shared/remote/dto-installers';
import type { Choice } from '../../ui/contract';
import type { ListRow } from '../../ui/list';
import type { InstallSession } from './data';

/** The session the installers are opened in, as it is now. */
export interface InstallerTarget extends InstallSession {
  /** A plain terminal takes no prompt: only installs in the background. */
  readonly isTerminal: boolean;
  /** Only a session that runs takes a prompt. */
  readonly isRunning: boolean;
  readonly state: CatalogSessionState;
}

export type InstallerActionId = 'insert' | 'run' | 'background' | 'cancel' | 'delete';

export interface InstallerAction {
  readonly id: InstallerActionId;
  readonly label: string;
  /** Why it cannot be done now. */
  readonly disabled?: string;
  readonly danger?: boolean;
}

export const categoryChoices = (installers: readonly DeviceInstaller[]): Choice[] => [{ id: '', title: 'All' }, ...categoriesOf(installers).map((category) => ({ id: category, title: category }))];

/** The entries of a category, '' for all of them. */
export const categoryEntries = (installers: readonly DeviceInstaller[], category: string): DeviceInstaller[] => filterInstallers(installers, '', category);

/** How an entry reads in the list: the filter looks in all of it. */
export function installerRow(entry: DeviceInstaller, run: DeviceInstallerRun | undefined): ListRow {
  const badge = run ? runWords(run.status).badge : undefined;
  return { title: entry.name, detail: [entry.owner, entry.category, badge].filter(Boolean).join(' · ') };
}

/** What an entry open shows: what it is, where from and how its last run went. */
export function installerDetail(entry: DeviceInstaller, run: DeviceInstallerRun | undefined): string[] {
  return [entry.description, `${entry.category} · ${entry.url}`, run ? runDetail(run) : ''].filter(Boolean);
}

const NOT_RUNNING = 'The session is not running.';

function runAction({ state }: InstallerTarget): InstallerAction {
  const { ok, reason = '' } = canRun({ kind: 'custom' }, { target: 'agent', state });
  return ok ? { id: 'run', label: 'Run' } : { id: 'run', label: 'Run', disabled: reason };
}

function backgroundAction(run: DeviceInstallerRun | undefined): InstallerAction {
  if (isInstalling(run)) return { id: 'cancel', label: 'Cancel install' };
  return { id: 'background', label: isInstalled(run) ? 'Update in background' : 'Run in background' };
}

/** The ways to type the prompt in the session: none in a plain terminal. */
function typedActions(target: InstallerTarget): InstallerAction[] {
  if (target.isTerminal) return [];
  const insert: InstallerAction = { id: 'insert', label: 'Insert' };
  if (target.isRunning) return [insert, runAction(target)];
  return [
    { ...insert, disabled: NOT_RUNNING },
    { id: 'run', label: 'Run', disabled: NOT_RUNNING },
  ];
}

/** The ways to install an entry, then Delete. */
export function installerActions(run: DeviceInstallerRun | undefined, target: InstallerTarget): InstallerAction[] {
  return [...typedActions(target), backgroundAction(run), { id: 'delete', label: 'Delete', danger: true }];
}
