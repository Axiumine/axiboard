// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The picks of the History's branches and tags as its list and its menu reach them.
import { useShell } from '../../ui/hooks';
import type { History } from './graph-data';
import { pickRefs, type Picking, type Picks } from './graph-picks';
import { sectionsOf, ticked, type Listing } from './ref-rows';

/** "Select in Branches Dropdown" and "Unselect", of one repository. */
export interface BranchPicks {
  readonly selected: (name: string) => boolean;
  readonly set: (name: string, on: boolean) => void;
}

export interface HistoryPicks {
  readonly listing: Listing;
  readonly picking: Picking;
  readonly picksOf: (folder: string) => BranchPicks;
}

export function useHistoryPicks(id: string, picks: Picks, history: History): HistoryPicks {
  const { link, dialogs } = useShell();
  const listing: Listing = { slices: history.slices, configs: history.configs, branchesOf: history.branchesOf, tagsOf: picks.tagsOf };
  const picking: Picking = { link, dialogs, id, keepTags: picks.keepTags, choose: history.choose, reload: history.read.reload };
  const picksOf = (folder: string): BranchPicks => ({
    // 'all' takes every name, those not listed too.
    selected: (name) => {
      const selection = history.branchesOf(folder);
      return selection === 'all' || selection.includes(name);
    },
    set: (name, on) => {
      // With Show Remote off too: unticking a local branch does not drop the remote ones, as on the desktop.
      const configs = { ...listing.configs, [folder]: { ...listing.configs[folder], showRemoteBranches: true } };
      const changes = sectionsOf({ ...listing, configs }, 'branches', 1)
        .filter((section) => section.folder === folder)
        .map((section) => ticked(section, name, on));
      void pickRefs(picking, 'branches', changes);
    },
  });
  return { listing, picking, picksOf };
}
