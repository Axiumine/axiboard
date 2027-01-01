// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the Worktrees list.
import type { Session } from '@axiboard/shared/remote/dto';
import { FILTERS, SORT_ORDERS } from '@axiboard/shared/worktree-list';
import { pickable } from '@axiboard/shared/worktree-remove';
import { HG_NO_FILTERS } from '@axiboard/shared/worktree-vcs';
import type { KeyBinding } from '../../ui/contract';
import { useKeys } from '../../ui/hooks';
import { collapse, entriesOf, perform, type Acting } from './actions';
import { run } from './ops';
import { removeTicked } from './remove-many';
import type { RowActions } from './menu';
import type { Row } from './rows';
import { isHg } from './vcs-words';

export interface ListKeys {
  readonly focused: boolean;
  readonly acting: Acting;
  readonly row: Row | undefined;
  readonly running: ReadonlyMap<string, readonly Session[]>;
  readonly refresh: () => void;
  readonly versions: { readonly both: boolean; readonly toggle: () => void };
}

/** Does `id` when the row offers it. */
function on({ acting, row, running }: ListKeys, id: RowActions): void {
  if (row && entriesOf(acting, row, running).some((entry) => entry.id === id)) void perform(acting, row, id);
}

export async function openMenu({ acting, row, running }: ListKeys): Promise<void> {
  const entries = entriesOf(acting, row, running);
  if (!row || !entries.length) return;
  const chosen = await acting.ops.dialogs.pick({ title: 'Actions', choices: entries });
  const entry = entries.find((one) => one.id === chosen);
  if (entry) await perform(acting, row, entry.id);
}

export async function pickFilter({ acting }: ListKeys): Promise<void> {
  const offered = isHg(acting.ops.id) ? FILTERS.filter((item) => !HG_NO_FILTERS.has(item.key)) : FILTERS;
  const chosen = await acting.ops.dialogs.pick({ title: 'Show worktrees', choices: offered.map((item) => ({ id: item.key, title: item.label })), initial: acting.state.filter });
  const filter = offered.find((item) => item.key === chosen);
  if (filter) acting.state.set({ filter: filter.key });
}

export async function pickOrder({ acting }: ListKeys): Promise<void> {
  const { ops, listing } = acting;
  // Mercurial's order is the repository's own.
  const named = (item: (typeof SORT_ORDERS)[number]): string => (item.key === 'default' && isHg(ops.id) ? 'Repository order' : item.label);
  const chosen = await ops.dialogs.pick({ title: 'Sort worktrees', choices: SORT_ORDERS.map((item) => ({ id: item.key, title: named(item) })), initial: listing.settings.sortOrder });
  const order = SORT_ORDERS.find((item) => item.key === chosen);
  if (!order) return;
  await run(ops, 'Saving…', { call: () => ops.link.request('set-worktree-settings', ops.id, { sortOrder: order.key }), ok: 'Sorted' });
}

/** Removes the ticked ones; with none ticked, the one of the row. */
async function remove(keys: ListKeys): Promise<void> {
  const { acting, running } = keys;
  const { state, listing, ops } = acting;
  if (!state.ticked.size) {
    on(keys, 'remove');
    return;
  }
  if (await removeTicked(ops, { repositories: listing.repositories, picked: [...state.ticked], running, preRemoveCmd: listing.settings.preRemoveCmd })) state.set({ ticked: new Set() });
}

function tick({ acting, row }: ListKeys): void {
  if (row?.kind === 'worktree' && pickable(row.wt)) acting.state.tick(row.wt.path);
}

/** Lock and prune, which Mercurial's shares have not. */
function upkeepKeys(keys: ListKeys): KeyBinding[] {
  const { acting, row } = keys;
  if (isHg(acting.ops.id)) return [];
  return [
    { key: 'l', label: 'lock', run: () => on(keys, 'lock') },
    { key: 'p', label: 'prune', run: () => row && void perform(acting, { kind: 'repo', key: row.repo.id, repo: row.repo, count: 0, collapsed: false }, 'prune') },
  ];
}

function listKeys(keys: ListKeys): KeyBinding[] {
  const { acting, row, versions } = keys;
  const state = acting.state;
  return [
    { key: 'n', label: 'new', run: () => row && state.set({ panel: { kind: 'create', repo: row.repo.mainPath } }) },
    { key: '.', label: 'more', run: () => void openMenu(keys) },
    { key: 'space', label: 'tick', run: () => tick(keys) },
    { key: 'd', label: 'remove', run: () => void remove(keys) },
    { key: 'c', label: 'changes', run: () => on(keys, 'changes') },
    { key: 'o', label: 'session', run: () => on(keys, 'new-session') },
    { key: 'a', label: 'attach', run: () => on(keys, row?.kind === 'worktree' && row.wt.attached ? 'detach' : 'attach') },
    // Not 'move': the status line would join it to the cursor's arrows.
    { key: 'v', label: 'move folder', run: () => on(keys, 'move') },
    { key: 'y', label: 'copy path', run: () => on(keys, 'copy') },
    ...upkeepKeys(keys),
    { key: 'f', label: 'filter', run: () => void pickFilter(keys) },
    { key: 's', label: 'sort', run: () => void pickOrder(keys) },
    { key: 'e', label: 'settings', run: () => state.set({ panel: { kind: 'settings' } }) },
    { key: 'r', label: 'refresh', run: keys.refresh },
    ...(versions.both ? [{ key: 'm', label: 'git/hg', run: versions.toggle }] : []),
    ...(state.ticked.size ? [{ key: 'escape', label: 'untick', run: () => state.set({ ticked: new Set() }) }] : []),
  ];
}

/** Return on a repository opens or closes it; on a worktree it shows what it offers. */
export function open(keys: ListKeys, row: Row): void {
  if (row.kind === 'repo') void collapse(keys.acting, row.repo.id);
  else void openMenu({ ...keys, row });
}

export function useListKeys(keys: ListKeys): void {
  useKeys(keys.focused && keys.acting.state.panel.kind === 'list', listKeys(keys));
}
