// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the installers list, what an entry shows and what can be done with it.
import { canRun, type CatalogSessionState } from '@axiboard/shared/command-catalog-model';
import { categoriesOf, isInstalled, isInstalling, runDetail, runWords } from '@axiboard/shared/installers-text';
import type { DeviceInstaller, DeviceInstallerRun } from '@axiboard/shared/remote/dto-installers';
import { adoptCategory } from '../../../../src/common/installers/model';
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

export type InstallerActionId = 'insert' | 'run' | 'copy' | 'background' | 'cancel' | 'delete';

export interface InstallerAction {
  readonly id: InstallerActionId;
  readonly label: string;
  /** Why it cannot be done now. */
  readonly disabled?: string;
  readonly danger?: boolean;
}

/** The tab of a list narrowed to several categories. */
export const SEVERAL = '*';

/** The categories the list is narrowed to, of those there still are; null is all of them, as on the desktop. */
export function narrowedTo(installers: readonly DeviceInstaller[], chosen: readonly string[] | null): string[] | null {
  const there = categoriesOf(installers).filter((category) => chosen?.includes(category));
  return there.length > 0 ? there : null;
}

export function categoryChoices(installers: readonly DeviceInstaller[], narrowed: readonly string[] | null): Choice[] {
  const several = narrowed && narrowed.length > 1 ? [{ id: SEVERAL, title: `${narrowed.length} categories` }] : [];
  return [{ id: '', title: 'All' }, ...several, ...categoriesOf(installers).map((category) => ({ id: category, title: category }))];
}

/** The category a new entry starts with: the one the list is narrowed to, when it is one. */
export const startCategory = (narrowed: readonly string[] | null): string => (narrowed?.length === 1 ? narrowed.join('') : '');

/** What the list is narrowed to once an entry is saved, so that it shows: null when it shows already. */
export function widenedTo(installers: readonly DeviceInstaller[], narrowed: readonly string[] | null, saved: string): string[] | null {
  if (!narrowed) return null;
  // The computer keeps the spelling of a category that is there already.
  const category = adoptCategory(saved.replace(/\s+/g, ' ').trim(), installers);
  return narrowed.includes(category) ? null : [...narrowed, category];
}

/** The entries of the categories, null for all of them. */
export const categoryEntries = (installers: readonly DeviceInstaller[], narrowed: readonly string[] | null): DeviceInstaller[] => installers.filter((entry) => narrowed?.includes(entry.category) ?? true);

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

/** The ways to type the prompt in the session; a plain terminal has it copied, as on the desktop. */
function typedActions(target: InstallerTarget): InstallerAction[] {
  if (target.isTerminal) return [{ id: 'copy', label: 'Copy prompt' }];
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
