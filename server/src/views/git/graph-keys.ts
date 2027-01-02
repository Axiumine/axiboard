// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the History list.
import { compareBase } from '@axiboard/shared/git-compare';
import { sliceInfo, type RepoRow } from '@axiboard/shared/git-multi-history';
import type { KeyBinding } from '../../ui/contract';
import { useCopy } from '../../ui/clipboard';
import { useKeys, useShell } from '../../ui/hooks';
import { openRowMenu } from './graph-menu';
import type { Ticks } from './graph-ticks';
import type { History } from './graph-data';
import type { Runner } from './runner';
import { fetchAll, pull, push, type Sync } from './sync';
import type { Shown } from './shown';
import type { Versions } from './vcs';
import type { Repository } from '@axiboard/shared/remote/dto-git';

export interface GraphKeys {
  readonly focused: boolean;
  readonly projectId: string;
  readonly versions: Versions;
  readonly history: History;
  readonly shown: Shown;
  readonly repos: readonly Repository[];
  readonly ticks: Ticks;
  readonly runner: Runner;
  readonly current: () => RepoRow | null;
}

/** What is asked about the row under the cursor. */
function useRowMenu({ versions, history, ticks, runner, current }: GraphKeys): () => void {
  const { link, dialogs } = useShell();
  const copy = useCopy();
  return () => {
    const row = current();
    if (!row) return;
    const rows = history.merged.rows;
    const baseKey = compareBase(null, ticks.ticked);
    // Empty for a folder not read: the spread of nothing changes nothing.
    const info = { ...sliceInfo(undefined), ...history.infos[row.folder] };
    void link
      .request('get-git-graph-remotes', versions.id, row.folder)
      .catch(() => ({ remotes: [] }))
      .then((answer) =>
        openRowMenu({
          link,
          dialogs,
          id: versions.id,
          row,
          base: rows.find((one) => one.hash === baseKey) ?? null,
          context: { ...info, remotes: (answer.remotes ?? []).map((remote) => remote.name), hg: versions.vcs === 'hg', defaults: history.read.data?.defaults },
          act: (action, about) => void runner.act(row.folder, action, about),
          compare: (chosen) => ticks.compare(rows, chosen),
          tick: () => ticks.tick(row.hash),
          copy: (text) => {
            copy(text);
          },
        }),
      );
  };
}

/** The push, the pull and the fetch of the repository the toolbar is of. */
function syncKeys(keys: GraphKeys, sync: Sync): KeyBinding[] {
  const repo = keys.repos.find((one) => one.path === keys.shown.primary);
  return [
    { key: 'p', label: 'pull', run: () => repo && void pull(sync, repo) },
    { key: 'shift+p', label: 'push', run: () => repo && void push(sync, repo) },
    { key: 'f', label: 'fetch', run: () => repo && void fetchAll(sync, repo) },
  ];
}

export function useGraphKeys(keys: GraphKeys): void {
  const { focused, projectId, versions, history, shown, ticks, runner } = keys;
  const { link, dialogs, navigation } = useShell();
  const menu = useRowMenu(keys);
  const sync: Sync = { link, dialogs, id: versions.id, vcs: versions.vcs, runner };
  const rows = history.merged.rows;
  const settings = link.has('get-git-graph-repo-config') && versions.vcs === 'git';
  useKeys(focused && ticks.opened === null, [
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
    { key: 'shift+m', label: 'load more', run: history.loadMore },
    { key: 'r', label: 'refresh', run: history.read.reload },
    { key: 'x', run: runner.cancel },
    ...syncKeys(keys, sync),
    ...(settings ? [{ key: 's', label: 'settings', run: () => shown.primary && navigation.open('git.settings', { projectId, folder: shown.primary }) }] : []),
    ...(versions.both ? [{ key: 'm', label: 'git/hg', run: versions.toggle }] : []),
    ...(ticks.ticked.size ? [{ key: 'escape', label: 'unselect', run: ticks.clear }] : []),
  ]);
}
