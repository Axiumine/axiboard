// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu a long press opens on a file or folder of the Git tab's Changes
// list: stage or unstage, Discard Changes… (in "Changes" only), and the
// .gitignore entries the desktop's git-change-actions.js offers for it.

import { discardTargets, ignoreOptions, inTarget, type ChangeTarget } from '@axiboard/shared/git-change-actions';

import { isFolderEntry, type Change } from './model';
import type { Section } from './staging';

export type ChangeMenuAction = 'stage' | 'unstage' | 'discard' | 'ignore' | 'untrack';
export type ChangeMenuEntry = { action: ChangeMenuAction; label: string; destructive?: boolean };

/**
 * What the computer can do: staging, discarding, editing .gitignore. `folded`: its list is the short one, where a
 * Discard leaves a new folder shown as one row as it is. `hg`: a Mercurial repository, whose ignore file is .hgignore.
 */
export type ChangeMenuCan = { stage: boolean; discard: boolean; ignore: boolean; folded?: boolean; hg?: boolean };

/** The changes of `section` a row stands for: the file itself, or what a folder holds. */
export function sectionChangesIn(section: Section, target: ChangeTarget): Change[] {
  return section.changes.filter((change) => inTarget(change.path, target));
}

export function changeMenu(section: Section, target: ChangeTarget, all: Change[], can: ChangeMenuCan): ChangeMenuEntry[] {
  const entries: ChangeMenuEntry[] = [];
  if (can.stage && sectionChangesIn(section, target).length) {
    entries.push(section.stage
      ? { action: 'stage', label: section.key === 'merge' ? 'Stage (Mark as Resolved)' : 'Stage Changes' }
      : { action: 'unstage', label: 'Unstage Changes' });
  }
  if (section.key === 'changes' && can.discard && discardTargets(all, target, can.folded).length) {
    entries.push({ action: 'discard', label: 'Discard Changes…', destructive: true });
  }
  // The ignore file is not offered to itself (ignoreOptions leaves .gitignore out).
  if (can.ignore && section.key !== 'merge' && !(can.hg && target.path === '.hgignore')) {
    const options = ignoreOptions(all, target);
    const [file, tool] = can.hg ? ['.hgignore', 'Mercurial'] : ['.gitignore', 'Git'];
    if (options.ignore) entries.push({ action: 'ignore', label: isFolderEntry(target.path) ? `Add Folder to ${file}` : `Add to ${file}` });
    if (options.untrack) entries.push({ action: 'untrack', label: `Add to ${file} and Remove from ${tool}…`, destructive: true });
  }
  return entries;
}
