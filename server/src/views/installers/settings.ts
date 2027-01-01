// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of the installers as a list: each with its value, what it can be, and what a pick saves.
import { INSTALL_SCOPES, INSTALL_TIMEOUTS, INSTALLER_CLIS, installerCliName } from '@axiboard/shared/installers-text';
import type { DeviceInstallers, DeviceInstallerSettings } from '@axiboard/shared/remote/dto-installers';
import type { Choice } from '../../ui/contract';

export const PROMPT_ID = 'prompt';
export const RESTORE_ID = 'restore';
export const IMPORT_ID = 'import';
export const EXPORT_ID = 'export';

interface Setting {
  readonly id: keyof DeviceInstallerSettings;
  readonly title: string;
  /** The id of the choice in force. */
  readonly value: (settings: DeviceInstallerSettings) => string;
  /** The value in words, one set elsewhere too (a time limit that is not offered). */
  readonly said: (settings: DeviceInstallerSettings) => string;
  readonly choices: (data: Pick<DeviceInstallers, 'clis'>) => Choice[];
  readonly change: (choice: string) => Partial<DeviceInstallerSettings>;
}

const ENGINES: readonly DeviceInstallerSettings['engine'][] = ['session', ...INSTALLER_CLIS];
const minutes = (count: number): string => `${count} min`;

const SETTINGS: readonly Setting[] = [
  {
    id: 'confirm',
    title: 'Ask before running',
    value: ({ confirm }) => (confirm ? 'on' : 'off'),
    said: ({ confirm }) => (confirm ? 'On' : 'Off'),
    choices: () => [
      { id: 'on', title: 'On' },
      { id: 'off', title: 'Off' },
    ],
    change: (choice) => ({ confirm: choice === 'on' }),
  },
  {
    id: 'scope',
    title: 'Where to install',
    value: ({ scope }) => scope,
    said: ({ scope }) =>
      INSTALL_SCOPES.filter(({ key }) => key === scope)
        .map(({ label }) => label)
        .join(''),
    choices: () => INSTALL_SCOPES.map(({ key, label }) => ({ id: key, title: label })),
    change: (choice) => {
      const scope = INSTALL_SCOPES.find(({ key }) => key === choice)?.key;
      return scope ? { scope } : {};
    },
  },
  {
    id: 'engine',
    title: 'CLI for installs in the background',
    value: ({ engine }) => engine,
    said: ({ engine }) => installerCliName(engine),
    choices: ({ clis }) => ['session', ...clis].map((id) => ({ id, title: installerCliName(id) })),
    change: (choice) => {
      const engine = ENGINES.find((known) => known === choice);
      return engine ? { engine } : {};
    },
  },
  {
    id: 'timeoutMin',
    title: 'Time limit of an install in the background',
    value: ({ timeoutMin }) => String(timeoutMin),
    said: ({ timeoutMin }) => minutes(timeoutMin),
    choices: () => INSTALL_TIMEOUTS.map((count) => ({ id: String(count), title: minutes(count) })),
    change: (choice) => ({ timeoutMin: Number(choice) }),
  },
];

const settingOf = (id: string): Setting | undefined => SETTINGS.find((setting) => setting.id === id);

/** The install prompt, and whose it is. */
const promptRow = ({ settings }: DeviceInstallers): Choice => ({ id: PROMPT_ID, title: 'Install prompt', detail: settings.template ? 'Yours' : 'The default one' });

/** The list's files: what comes from one, and the user's own entries to one. */
function fileRows({ installers }: DeviceInstallers): Choice[] {
  const own = installers.filter(({ origin }) => origin === 'own').length;
  return [
    { id: IMPORT_ID, title: 'Import installers…' },
    { id: EXPORT_ID, title: 'Export your installers…', detail: `${own} of your own` },
  ];
}

/** A row per setting, the install prompt, the list's files, and Restore defaults when an entry of the app's was changed. */
export function settingRows(data: DeviceInstallers): Choice[] {
  const rows = SETTINGS.map((setting) => ({ id: setting.id, title: setting.title, detail: setting.said(data.settings) }));
  const restore = data.changedDefaults ? [{ id: RESTORE_ID, title: 'Restore defaults' }] : [];
  return [...rows, promptRow(data), ...fileRows(data), ...restore];
}

/** What the pick dialog of a setting offers; null for a row that is no setting. */
export function settingPick(data: DeviceInstallers, id: string): { title: string; choices: Choice[]; initial: string } | null {
  const setting = settingOf(id);
  return setting ? { title: setting.title, choices: setting.choices(data), initial: setting.value(data.settings) } : null;
}

export const settingChange = (id: string, choice: string): Partial<DeviceInstallerSettings> => settingOf(id)?.change(choice) ?? {};
