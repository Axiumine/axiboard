// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of the sessions that work in a worktree start_session made.
//
// Such a worktree is a new folder with no settings of its own, and the session
// in it starts with those of the folder the worktree came from. What that
// session starts in turn must get the same: with the global ones, a session of
// a strict folder could start others that may do more than it. So the folder a
// worktree came from is remembered, also after the app closes, and its settings
// lie under what the user sets for the worktree itself.
//
// A worktree the user makes is not here: the sessions there start as the user's.

import { resolveEffectiveSettings } from './resolve-effective-settings';
import { isList } from '../common/unknown-values';

interface WorktreeSettingsDeps<T extends object> {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  /** The settings that apply in a folder: the global ones under its own. */
  settingsFor: (folder: string) => T;
}

/** Each worktree with the folder it came from, the oldest first. */
const KEY = 'agentSessions:worktrees';
const MAX_REMEMBERED = 500;

/** A remembered worktree and the folder it came from: whatever else is stored there is left out. */
const isPair = (value: unknown): value is [string, string] => isList(value) && value.length === 2 && value.every((part) => typeof part === 'string');

export class WorktreeSettings<T extends object> {
  private readonly deps: WorktreeSettingsDeps<T>;
  private readonly cameFrom: Map<string, string>;

  constructor(deps: WorktreeSettingsDeps<T>) {
    this.deps = deps;
    const saved = deps.getSetting(KEY);
    this.cameFrom = new Map(isList(saved) ? saved.filter(isPair) : []);
  }

  /** start_session made this worktree for a session that starts with the settings of `folder`. */
  remember(worktree: string, folder: string): void {
    this.cameFrom.delete(worktree); // it goes to the end
    this.cameFrom.set(worktree, folder);
    const kept = [...this.cameFrom].slice(-MAX_REMEMBERED);
    this.cameFrom.clear();
    for (const [key, value] of kept) this.cameFrom.set(key, value);
    this.deps.setSetting(KEY, kept);
  }

  /** The folder, the one it came from, and so on, each once: a path may have been used again. */
  private lineOf(folder: string): string[] {
    const line = [folder];
    let next = this.cameFrom.get(folder);
    while (next !== undefined && !line.includes(next)) {
      line.push(next);
      next = this.cameFrom.get(next);
    }
    return line;
  }

  /** The settings a session started by a session gets in a folder. */
  readonly settingsFor = (folder: string): T => {
    const [first = folder, ...worktrees] = this.lineOf(folder).reverse();
    return worktrees.reduce(
      (settings, worktree) => resolveEffectiveSettings(settings, {}, (this.deps.getSetting(`project:${worktree}`) ?? {}) as Partial<T>),
      this.deps.settingsFor(first),
    );
  };
}
