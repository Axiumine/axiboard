// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the shell keeps for its views: the preferences, the drafts and the commands offered now.
import path from 'node:path';
import { createCommandRegistry, type CommandRegistry } from './command-registry';
import { createDrafts, type Drafts } from './drafts';
import { createPreferences, type Preferences } from './preferences';
import { createWaiting, type Waiting } from './waiting';

export interface ShellStores {
  readonly preferences: Preferences;
  readonly drafts: Drafts;
  readonly commands: CommandRegistry;
  /** What waits for the person, as the shell draws it. */
  readonly waiting: Waiting;
}

/**
 * `folder` is <data>/server; with none, all of it is in memory, as in a test. A second window starts with the preferences
 * of the first and writes neither them nor a draft: the two would write over each other.
 */
export function createShellStores(folder: string | null, second = false): ShellStores {
  const file = (name: string): string | null => (folder === null ? null : path.join(folder, name));
  return { preferences: createPreferences(file('interface.json'), undefined, !second), drafts: createDrafts(second ? null : file('drafts.json')), commands: createCommandRegistry(), waiting: createWaiting() };
}

/** What was just written is on disk: as the program ends. */
export function flushStores({ preferences, drafts }: ShellStores): void {
  preferences.kept.flush();
  drafts.kept.flush();
}
