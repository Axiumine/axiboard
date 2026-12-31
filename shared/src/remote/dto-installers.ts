// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired device reads of the installers of the Commands palette, and of the use of the skills (remote-installers.ts).
import type { SkillUse } from '../command-catalog-model';

export interface DeviceInstaller {
  id: string;
  url: string;
  name: string;
  owner: string;
  description: string;
  category: string;
  origin: 'default' | 'changed' | 'own';
}

/** The last run in the background of an entry. */
export interface DeviceInstallerRun {
  status: 'waiting' | 'running' | 'cancelled' | 'interrupted' | 'installed' | 'already' | 'failed';
  cli: string;
  folder: string;
  summary: string;
  startedAt: number;
  endedAt: number | null;
}

export interface DeviceInstallerSettings {
  confirm: boolean;
  scope: 'recommended' | 'user' | 'project';
  engine: 'session' | 'claude' | 'codex' | 'opencode';
  timeoutMin: number;
  /** The user's install prompt; null is the default. Absent from an older computer. */
  template?: string | null;
}

export interface DeviceInstallers {
  installers: DeviceInstaller[];
  /** By the entry's id. */
  runs: Record<string, DeviceInstallerRun>;
  settings: DeviceInstallerSettings;
  changedDefaults: number;
  clis: string[];
  defaultTemplate?: string;
}

/** By entry id of the command catalog: the use of a skill or command (absent: not tracked). */
export type DeviceSkillUsage = Record<string, { used?: SkillUse }>;
