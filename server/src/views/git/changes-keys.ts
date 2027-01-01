// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the Changes list, and of the diff beside it.
import type { KeyBinding } from '../../ui/contract';
import { turnDiffLayout } from '../../ui/diff-layout';
import { escapeIsHeld, useKeys } from '../../ui/hooks';
import { discard, pathsOf, stageFiles } from './changes-ops';
import { changesOf, type ChangeRow } from './changes-rows';
import type { ChangesStore } from './changes-state';
import type { MenuAsks } from './changes-menu';
import { runChoice, menuOf } from './changes-menu';
import { sectionPaths } from '@axiboard/shared/git-staging';
import type { Dialogs } from '../../ui/contract';

export interface ChangesKeys {
  readonly focused: boolean;
  readonly row: ChangeRow | undefined;
  readonly state: ChangesStore;
  readonly asks: MenuAsks;
  readonly dialogs: Dialogs;
  readonly versions: { readonly both: boolean; readonly toggle: () => void };
  readonly refresh: () => void;
  readonly cancel: () => void;
}

/** Stages or unstages the whole section of the row, or everything of its repository. */
function stageAll({ row, asks }: ChangesKeys): void {
  if (!row || row.kind === 'note') return;
  if (row.kind === 'repo') void stageFiles(asks.ops, row.repo.path, { paths: null, stage: true });
  else void stageFiles(asks.ops, row.repo.path, { paths: sectionPaths(row.section, changesOf(row.repo)), stage: row.section.stage });
}

function stageRow({ row, asks }: ChangesKeys): void {
  const asked = row && row.kind !== 'repo' ? pathsOf(row) : null;
  if (row && asked) void stageFiles(asks.ops, row.repo.path, asked);
}

async function openMenu(keys: ChangesKeys): Promise<void> {
  const { row, asks, dialogs } = keys;
  if (!row) return;
  const choices = menuOf(row, asks);
  if (!choices.length) return;
  const id = await dialogs.pick({ title: 'Actions', choices });
  if (id) runChoice(row, id, asks);
}

function run(keys: ChangesKeys, id: string): void {
  if (keys.row && menuOf(keys.row, keys.asks).some((choice) => choice.id === id)) runChoice(keys.row, id, keys.asks);
}

function repoKeys(keys: ChangesKeys): KeyBinding[] {
  const { row, asks, state, versions } = keys;
  return [
    { key: 'c', label: 'commit', run: () => row && asks.commit(row.repo.path) },
    { key: 'p', label: 'pull', run: asks.pull },
    { key: 'shift+p', label: 'push', run: asks.push },
    { key: 'f', label: 'fetch', run: asks.fetch },
    { key: 'h', label: 'history', run: () => row && asks.history(row.repo.path) },
    { key: 't', label: 'tree', run: () => state.set({ tree: !state.tree }) },
    { key: 'v', label: 'split', run: turnDiffLayout },
    { key: 'r', label: 'refresh', run: keys.refresh },
    { key: 'x', run: keys.cancel },
    ...(versions.both ? [{ key: 'm', label: 'git/hg', run: versions.toggle }] : []),
  ];
}

function listKeys(keys: ChangesKeys): KeyBinding[] {
  const { row, state } = keys;
  return [
    { key: 's', label: 'stage', run: () => stageRow(keys) },
    { key: 'a', label: 'all', run: () => stageAll(keys) },
    {
      key: 'd',
      label: 'discard',
      run: () => {
        if (row?.kind === 'file' || row?.kind === 'folder') run(keys, 'discard');
        else if (row) void discard(keys.asks.ops, row.repo, null);
      },
    },
    { key: 'i', label: 'ignore', run: () => run(keys, 'ignore') },
    { key: 'l', label: 'lines', run: () => run(keys, 'lines') },
    { key: 'e', label: 'edit', run: () => run(keys, 'edit') },
    { key: '.', label: 'more', run: () => void openMenu(keys) },
    { key: 'right', label: 'diff', run: () => state.set({ side: 'right' }) },
    ...repoKeys(keys),
  ];
}

export function useChangesKeys(keys: ChangesKeys): void {
  const { focused, state } = keys;
  useKeys(focused && state.side === 'left', listKeys(keys));
  // Beside a diff the list's keys rest: it only goes back. The diff has keys of its own, and Escape while it finds.
  useKeys(focused && state.side === 'right' && state.panel.kind === 'diff', [
    { key: 'left', label: 'list', run: state.back },
    {
      key: 'escape',
      label: 'back',
      run: () => {
        if (!escapeIsHeld()) state.back();
      },
    },
  ]);
}
