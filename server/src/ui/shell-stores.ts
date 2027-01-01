// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the shell keeps for its views: the preferences, the drafts and the commands offered now.
import path from 'node:path';
import { createCommandRegistry, type CommandRegistry } from './command-registry';
import { createDrafts, type Drafts } from './drafts';
import { createPreferences, type Preferences } from './preferences';

export interface ShellStores {
  readonly preferences: Preferences;
  readonly drafts: Drafts;
  readonly commands: CommandRegistry;
}

/** `folder` is <data>/server; with none, all of it is in memory, as in a test. */
export function createShellStores(folder: string | null): ShellStores {
  const file = (name: string): string | null => (folder === null ? null : path.join(folder, name));
  return { preferences: createPreferences(file('interface.json')), drafts: createDrafts(file('drafts.json')), commands: createCommandRegistry() };
}

/** What was just written is on disk: as the program ends. */
export function flushStores({ preferences, drafts }: ShellStores): void {
  preferences.kept.flush();
  drafts.kept.flush();
}
