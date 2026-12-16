// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the windows get of the installers: the Installers tab of the Commands
// palette and its settings (get-installers, installers-changed).
import type { Installer } from './model';
import type { InstallResult, InstallerCli, InstallerSettings } from './prompt';

/** The last run in the background of an entry: it waits its turn, runs, or ended, as its agent said or before it could. */
export interface InstallerRun {
  status: 'waiting' | 'running' | 'cancelled' | 'interrupted' | InstallResult['status'];
  cli: string;
  folder: string;
  /** What the agent said at the end, or what went wrong. */
  summary: string;
  startedAt: number;
  endedAt: number | null;
}

export interface InstallersState {
  installers: Installer[];
  /** By the entry's id. */
  runs: Record<string, InstallerRun>;
  settings: InstallerSettings;
  /** How many of the app's entries the user changed or deleted. */
  changedDefaults: number;
  /** The CLIs turned on in Settings. */
  clis: InstallerCli[];
}
