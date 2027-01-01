// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the History list.
import type { KeyBinding } from '../../ui/contract';
import { useKeys } from '../../ui/hooks';
import { attempt } from './failure';
import { pickRepo } from './pick-repo';
import { openRepoTerminal } from './repo-terminal';
import type { Shown } from './shown';
import { fetchAll, pull, push, type Sync } from './sync';
import { useReach, useRowMenu, type Reach, type RowMenuKeys } from './use-row-menu';

export interface GraphKeys extends RowMenuKeys {
  readonly focused: boolean;
  readonly shown: Shown;
  /** Opens the Branches list. */
  readonly branches: () => void;
}

/** The pull and the push of a repository, asked which of several, and the fetch of the one the toolbar is of. */
function syncKeys(keys: GraphKeys, sync: Sync): KeyBinding[] {
  const { shown, repos } = keys;
  const primary = repos.find((one) => one.path === shown.primary);
  const picked = (title: string) => pickRepo({ dialogs: sync.dialogs, shown, repos, under: keys.current()?.folder ?? '' }, title);
  return [
    { key: 'p', label: 'pull', run: () => void picked('Pull which repository?').then((one) => one && pull(sync, one.repo)) },
    { key: 'shift+p', label: 'push', run: () => void picked('Push which repository?').then((one) => one && push(sync, one.repo, one.where)) },
    { key: 'f', label: 'fetch', run: () => primary && void fetchAll(sync, primary) },
  ];
}

/** A terminal in the repository of the row under the cursor, else in the one the toolbar is of. */
function terminalKey(keys: GraphKeys, reach: Reach): KeyBinding {
  const run = (): void => {
    const folder = keys.current()?.folder ?? keys.shown.primary;
    if (folder) void attempt(reach.dialogs, 'Terminal', () => openRepoTerminal(reach, { id: keys.versions.id, folder }));
  };
  return { key: 'shift+o', label: 'terminal', run };
}

export function useGraphKeys(keys: GraphKeys): void {
  const { focused, projectId, versions, history, shown, ticks, runner, slot } = keys;
  const reach = useReach();
  const { link, dialogs, navigation, copy } = reach;
  const menu = useRowMenu(keys);
  const sync: Sync = { link, dialogs, id: versions.id, vcs: versions.vcs, runner, slot, copy };
  const rows = history.merged.rows;
  const settings = link.has('get-git-graph-repo-config') && versions.vcs === 'git';
  useKeys(focused && ticks.opened === null && !slot.open, [
    {
      key: 'space',
      label: 'select',
      run: () => {
        const row = keys.current();
        if (row) ticks.tick(row.hash);
      },
    },
    { key: 'c', label: 'compare', run: () => ticks.compare(rows) },
    { key: '.', label: 'actions', run: menu },
    { key: 'o', label: 'repositories', run: () => void shown.choose(dialogs) },
    { key: 'b', label: 'branches', run: keys.branches },
    { key: 'shift+m', label: 'load more', run: history.loadMore },
    { key: 'r', label: 'refresh', run: history.read.reload },
    { key: 'x', run: runner.cancel },
    ...syncKeys(keys, sync),
    terminalKey(keys, reach),
    ...(settings ? [{ key: 's', label: 'settings', run: () => shown.primary && navigation.open('git.settings', { projectId, folder: shown.primary }) }] : []),
    ...(versions.both ? [{ key: 'm', label: 'git/hg', run: versions.toggle }] : []),
    ...(ticks.ticked.size ? [{ key: 'escape', label: 'unselect', run: ticks.clear }] : []),
  ]);
}
