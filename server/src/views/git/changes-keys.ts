// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the Changes list, and of the diff beside it.
import type { KeyBinding, Navigation } from '../../ui/contract';
import { turnDiffLayout } from '../../ui/diff-layout';
import { escapeIsHeld, useKeys, useShell } from '../../ui/hooks';
import { whoKeys } from '../agents/file-agents';
import { discard, pathsOf, stageFiles } from './changes-ops';
import { changesOf, type ChangeRow } from './changes-rows';
import type { ChangesStore } from './changes-state';
import type { MenuAsks } from './changes-menu';
import { canComment, runChoice, menuOf } from './changes-menu';
import { useComments } from './comments-data';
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

/** "Who changed it" of the file under the cursor, where the computer can tell. */
function whoOf({ row, asks }: ChangesKeys, navigation: Navigation): KeyBinding | null {
  if (row?.kind !== 'file' || !asks.ops.link.has('get-file-sessions')) return null;
  return whoKeys(navigation, `${row.repo.path}/${row.change.path}`);
}

async function openMenu(keys: ChangesKeys, who: KeyBinding | null): Promise<void> {
  const { row, asks, dialogs } = keys;
  if (!row) return;
  const choices = [...menuOf(row, asks), ...(who ? [{ id: 'who', title: 'Who changed it' }] : [])];
  if (!choices.length) return;
  const id = await dialogs.pick({ title: 'Actions', choices });
  if (who && id === 'who') who.run();
  else if (id) runChoice(row, id, asks);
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
    { key: 'shift+o', label: 'terminal', run: () => row && asks.terminal(row.repo.path) },
    { key: 'h', label: 'history', run: () => row && asks.history(row.repo.path) },
    { key: 't', label: 'tree', run: () => state.set({ tree: !state.tree }) },
    { key: 'v', label: 'split', run: turnDiffLayout },
    { key: 'r', label: 'refresh', run: keys.refresh },
    { key: 'x', run: keys.cancel },
    ...(versions.both ? [{ key: 'm', label: 'git/hg', run: versions.toggle }] : []),
  ];
}

/** "Comments (3)" of the repository of the row, where it has some. */
function commentsKeys({ row, asks }: ChangesKeys, count: number): KeyBinding[] {
  return row && count ? [{ key: 'n', label: `comments (${count})`, run: () => asks.comments(row.repo.path) }] : [];
}

/** To the branch, in Git alone, and to the comments. */
function scopeKeys(keys: ChangesKeys, count: number): KeyBinding[] {
  const { row, asks } = keys;
  const branch = row?.repo.git && asks.ops.vcs === 'git' ? [{ key: 'u', label: 'branch', run: () => asks.branch(row.repo.path) }] : [];
  return [...branch, ...commentsKeys(keys, count)];
}

function listKeys(keys: ChangesKeys, who: KeyBinding | null): KeyBinding[] {
  const { row, state } = keys;
  return [
    ...(who ? [who] : []),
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
    ...(keys.asks.ops.vcs === 'hg' ? [] : [{ key: 'l', label: 'lines', run: () => run(keys, 'lines') }]),
    { key: 'e', label: 'edit', run: () => run(keys, 'edit') },
    { key: '.', label: 'more', run: () => void openMenu(keys, who) },
    { key: 'right', label: 'diff', run: () => state.set({ side: 'right' }) },
    ...repoKeys(keys),
  ];
}

/** What the buttons over the desktop's diff do of its file: stage, unstage or mark resolved, and pick lines. */
function diffKeys(keys: ChangesKeys): KeyBinding[] {
  const { row, state } = keys;
  if (row?.kind !== 'file') return [];
  const word = row.section.stage ? 'stage' : 'unstage';
  const stage = (): void => {
    stageRow(keys);
    state.back();
  };
  // A conflict and Mercurial have no lines to stage.
  const lines = menuOf(row, keys.asks).some((choice) => choice.id === 'lines') ? [{ key: 'l', label: 'lines', run: () => run(keys, 'lines') }] : [];
  const comment = canComment(row) ? [{ key: 'c', label: 'comment', run: () => keys.asks.comment(row) }] : [];
  return [{ key: 's', label: row.section.key === 'merge' ? 'mark resolved' : word, run: stage }, ...lines, ...comment];
}

export function useChangesKeys(keys: ChangesKeys): void {
  const { focused, state, row, asks } = keys;
  const { navigation } = useShell();
  const count = useComments(asks.ops.id).kept.filter((one) => one.repo === row?.repo.path).length;
  useKeys(focused && state.side === 'left', [...listKeys(keys, whoOf(keys, navigation)), ...scopeKeys(keys, count)]);
  // Beside a diff the list's keys rest, but for what is done to its file. The diff has keys of its own, and Escape
  // while it finds.
  useKeys(focused && state.side === 'right' && state.panel.kind === 'diff', [
    ...diffKeys(keys),
    ...commentsKeys(keys, count),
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
