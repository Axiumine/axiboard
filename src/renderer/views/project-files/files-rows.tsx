// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of a tree on screen: what each tree drew, and repainting it for a tick or a
// selection (Enable Selection, then Delete N Selected) without rebuilding it.
import { mountIsland } from '../../app/mount';
import { FileRows, Note } from './FilesParts';
import type { FileRowView } from './FilesParts';
import { env } from './files-env';
import type { DirEntry, FilesState } from './files-tab-state';

/** What a tree drew: the rows as they were made, and what repainting them for a tick or a selection changes. */
export interface RowBase {
  entry: DirEntry;
  ticked: boolean;
  isDir: boolean;
  open: boolean;
  cut: boolean;
  depth: number;
  title: string;
  twistie: string;
  icon: string;
  click: FileRowView['onClick'];
  contextMenu: FileRowView['onContextMenu'];
  keyDown: FileRowView['onKeyDown'];
}
export interface TreePaint {
  state: FilesState;
  rows: RowBase[];
  selecting: boolean;
  selected: string | null | undefined;
  refreshed: boolean;
}
const treePaints = new WeakMap<HTMLElement, TreePaint>();

function rowView(base: RowBase, paint: TreePaint): FileRowView {
  const { state, selecting, refreshed } = paint;
  const { entry, isDir } = base;
  const picked = refreshed ? state.picked.has(entry.relativePath) : selecting && state.picked.has(entry.relativePath);
  return {
    rel: entry.relativePath,
    isDir,
    binary: !isDir && entry.type !== 'file',
    selected: paint.selected === entry.relativePath,
    cut: base.cut,
    picked,
    tickedAtDraw: base.ticked,
    checkbox: selecting,
    ariaSelected: selecting || refreshed,
    expanded: isDir ? base.open : null,
    // With selection on, a column of checkboxes comes first, before the indent.
    paddingLeft: 4 + (selecting ? 20 : 0) + base.depth * 12,
    title: base.title,
    name: entry.name,
    twistie: base.twistie,
    icon: base.icon,
    onClick: base.click,
    onContextMenu: base.contextMenu,
    onKeyDown: base.keyDown,
  };
}

/** The rows of a tree on screen, in the React root of its list. */
function paintTree(list: HTMLElement, paint: TreePaint): void {
  const rows = paint.rows.map((base) => rowView(base, paint));
  mountIsland(list, <FileRows rows={rows} />, { sync: true });
}

/** Draw a tree's rows, and keep what was drawn for the repaints that follow. */
export function drawTree(list: HTMLElement, paint: TreePaint): void {
  treePaints.set(list, paint);
  paintTree(list, paint);
}

/** A tree that is being drawn again is not repainted from what it was. */
export function forgetTree(list: HTMLElement): void {
  treePaints.delete(list);
}

/** A line where the tree has nothing to list. */
export function paintListNote(list: HTMLElement, text: string): void {
  treePaints.delete(list);
  mountIsland(list, <Note className="ws-card-text muted">{text}</Note>, { sync: true });
}

export function markSelectedRow(rel: string | null | undefined): void {
  env.projectViewer?.querySelectorAll<HTMLElement>('.ws-files-list').forEach((list) => {
    const paint = treePaints.get(list);
    if (!paint) return;
    paint.selected = rel;
    paintTree(list, paint);
  });
}

/** Tick or untick one row, without rebuilding the tree. */
export function setFilePicked(list: HTMLElement, state: FilesState, rel: string, on: boolean): void {
  const next = new Set(state.picked);
  if (on) next.add(rel);
  else next.delete(rel);
  state.picked = next;
  refreshPicks(list, state);
}

/** Bring the checkboxes, the rows and the count in line with state.picked. */
export function refreshPicks(list: HTMLElement, state: FilesState): void {
  const paint = treePaints.get(list);
  if (paint) {
    paint.refreshed = true;
    paintTree(list, paint);
  }
  refreshPickedCount(list, state);
}

export function refreshPickedCount(list: HTMLElement, state: FilesState): void {
  const count = list.closest('.ws-files-side')?.querySelector<HTMLElement>('.ws-files-count');
  if (!count) return;
  count.hidden = !state.selecting;
  count.textContent = state.selecting ? `${state.picked.size} selected` : '';
}
