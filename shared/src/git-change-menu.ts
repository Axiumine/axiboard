// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a file or folder of the Changes list: stage or unstage, Discard Changes… (in "Changes" only), and the
// .gitignore entries git-change-actions.ts offers for it.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import { discardTargets, ignoreOptions, inTarget, type ChangeTarget } from './git-change-actions';
import type { Section } from './git-staging';
import { isFolderEntry } from './git-tree';
import type { Change } from './remote/dto-git';

type ChangeMenuAction = 'stage' | 'unstage' | 'discard' | 'ignore' | 'untrack';
type ChangeMenuEntry = { action: ChangeMenuAction; label: string; destructive?: boolean };

/**
 * What the computer can do: staging, discarding, editing .gitignore. `folded`: its list is the short one, where a
 * Discard leaves a new folder shown as one row as it is. `hg`: a Mercurial repository, whose ignore file is .hgignore.
 */
type ChangeMenuCan = { stage: boolean; discard: boolean; ignore: boolean; folded?: boolean; hg?: boolean };

/** The changes of `section` a row stands for: the file itself, or what a folder holds. */
function sectionChangesIn(section: Section, target: ChangeTarget): Change[] {
  return section.changes.filter((change) => inTarget(change.path, target));
}

function stageEntry(section: Section, target: ChangeTarget): ChangeMenuEntry[] {
  if (!sectionChangesIn(section, target).length) return [];
  if (!section.stage) return [{ action: 'unstage', label: 'Unstage Changes' }];
  return [{ action: 'stage', label: section.key === 'merge' ? 'Stage (Mark as Resolved)' : 'Stage Changes' }];
}

/** The ignore file is not offered to itself (ignoreOptions leaves .gitignore out). */
function ignoreEntries(target: ChangeTarget, all: Change[], can: ChangeMenuCan): ChangeMenuEntry[] {
  if (can.hg && target.path === '.hgignore') return [];
  const options = ignoreOptions(all, target);
  const [file, tool] = can.hg ? ['.hgignore', 'Mercurial'] : ['.gitignore', 'Git'];
  const entries: ChangeMenuEntry[] = [];
  if (options.ignore) entries.push({ action: 'ignore', label: isFolderEntry(target.path) ? `Add Folder to ${file}` : `Add to ${file}` });
  if (options.untrack) entries.push({ action: 'untrack', label: `Add to ${file} and Remove from ${tool}…`, destructive: true });
  return entries;
}

function changeMenu(section: Section, target: ChangeTarget, all: Change[], can: ChangeMenuCan): ChangeMenuEntry[] {
  const entries: ChangeMenuEntry[] = can.stage ? stageEntry(section, target) : [];
  if (section.key === 'changes' && can.discard && discardTargets(all, target, can.folded).length) {
    entries.push({ action: 'discard', label: 'Discard Changes…', destructive: true });
  }
  if (can.ignore && section.key !== 'merge') entries.push(...ignoreEntries(target, all, can));
  return entries;
}

export type { ChangeMenuAction, ChangeMenuEntry, ChangeMenuCan };

export { changeMenu, sectionChangesIn };
