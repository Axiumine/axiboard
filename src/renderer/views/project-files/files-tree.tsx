// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tree of a root: its folders' listings, and the rows drawn from them. What a row's right
// click and keys do (files-menu.ts, files-keys.ts) acts on the tree, so it is bound to it
// (`bindTreeRows`, by files-tab-env.ts) instead of imported.
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import type { DirListingAnswer } from '../../../common/ipc/types';
import { elementOf, isInput } from '../../ui/event-target';
import type { FilesProject as Project } from '../files-common/paths';
import { activeElementInPage } from '../sidebar/owner-document';
import { openFileInProjectEditor } from './files-editors';
import { env } from './files-env';
import { drawTree, forgetTree, paintListNote, refreshPickedCount, setFilePicked } from './files-rows';
import type { RowBase, TreePaint } from './files-rows';
import { currentFilesRoot, FILES_HIDDEN, filesState, kept } from './files-store';
import { asked } from './files-tab-state';
import type { DirEntry, FilesState } from './files-tab-state';
import { renderTimeline } from './files-timeline';

export const FILES_LIST_TTL_MS = 10 * 1000;

/** A row of a tree, or (entry null) its empty part, which stands for the folder itself. */
export interface ExplorerTarget {
  project: Project;
  root: string;
  entry: DirEntry | null;
}

interface TreeRowActions {
  /** A right click on a row. */
  menu(target: ExplorerTarget, at: { x: number; y: number }): void;
  /** A key pressed on a row, which `activate` opens. */
  key(event: KeyboardEvent, target: ExplorerTarget, row: HTMLElement, activate: () => unknown): void;
}

let rowActions: TreeRowActions;

export function bindTreeRows(actions: TreeRowActions): void {
  rowActions = actions;
}

function listingOf(result: DirListingAnswer | { ok: false; error: string } | null | undefined): { entries: DirEntry[]; error: string | null } {
  if (result?.ok) return { entries: result.entries, error: null };
  return { entries: [], error: result?.error || 'Could not read the folder' };
}

export async function listProjectDir(project: Project, state: FilesState, rel: string): Promise<DirEntry[]> {
  const cached = state.cache.get(rel);
  if (cached && Date.now() - cached.at < FILES_LIST_TTL_MS) return cached.entries;
  const generation = state.cacheGeneration || 0;
  const result = await asked(() => window.api.listProjectDirectory(state.root || project.root, rel));
  if (generation !== (state.cacheGeneration || 0)) return [];
  const listing = listingOf(result);
  state.cache.set(rel, { at: Date.now(), ...listing });
  return listing.entries;
}

interface Row {
  entry: DirEntry;
  depth: number;
}

/** The entries the tree shows: every open folder's, in order. */
async function visibleEntries(project: Project, state: FilesState): Promise<Row[]> {
  const rows: Row[] = [];
  async function walk(rel: string, depth: number): Promise<void> {
    const entries = await listProjectDir(project, state, rel);
    for (const entry of entries) {
      if (FILES_HIDDEN.has(entry.name)) continue;
      rows.push({ entry, depth });
      if (entry.type === 'directory' && state.expanded.has(entry.relativePath)) await walk(entry.relativePath, depth + 1);
    }
  }
  await walk('', 0);
  return rows;
}

/** The line shown in place of the rows: the root could not be read, or has nothing. */
function listNote(project: Project, state: FilesState, count: number): string | null {
  const rootError = state.cache.get('')?.error;
  if (rootError) return rootError;
  if (count) return null;
  return state.root === project.root ? 'The project folder is empty.' : 'This folder is empty.';
}

/** A tree being drawn. */
interface Tree {
  project: Project;
  list: HTMLElement;
  state: FilesState;
  root: string;
}

const focusRow = (list: HTMLElement, rel: string): void => list.querySelector<HTMLElement>(`.ws-file-row[data-rel="${CSS.escape(rel)}"]`)?.focus();

/** What opening a row does: a folder opens or closes, a file goes to the editor. */
function rowActivation({ project, list, state, root }: Tree, entry: DirEntry, open: boolean): () => Promise<void> {
  return async () => {
    if (entry.type === 'directory') {
      if (open) state.expanded.delete(entry.relativePath);
      else state.expanded.add(entry.relativePath);
      await renderFileTree(project, list, state);
      focusRow(list, entry.relativePath);
      return;
    }
    if (entry.type !== 'file') return;
    await openFileInProjectEditor(project, entry.relativePath, { allowExternal: true, root });
  };
}

function rowClick({ list, state }: Tree, entry: DirEntry, activate: () => Promise<void>): RowBase['click'] {
  return (event: ReactMouseEvent<HTMLElement>) => {
    // The checkbox only ticks; the rest of the row still opens.
    const target = elementOf(event.target);
    if (target && isInput(target) && target.classList.contains('ws-file-check')) {
      event.stopPropagation();
      setFilePicked(list, state, entry.relativePath, target.checked);
      return;
    }
    void activate();
  };
}

function rowMenu({ project, root }: Tree, entry: DirEntry): RowBase['contextMenu'] {
  return (event) => {
    event.preventDefault();
    event.stopPropagation();
    rowActions.menu({ project, root, entry }, { x: event.clientX, y: event.clientY });
  };
}

/** Space on a row, while rows are being ticked. */
function ticks(state: FilesState, event: ReactKeyboardEvent<HTMLElement>): boolean {
  return state.selecting && event.key === ' ' && !event.metaKey && !event.ctrlKey && !event.altKey;
}

function rowKey({ project, list, state, root }: Tree, entry: DirEntry, activate: () => Promise<void>): RowBase['keyDown'] {
  return (event) => {
    if (ticks(state, event)) {
      event.preventDefault();
      event.stopPropagation();
      setFilePicked(list, state, entry.relativePath, !state.picked.has(entry.relativePath));
      return;
    }
    rowActions.key(event.nativeEvent, { project, root, entry }, event.currentTarget, activate);
  };
}

const isCut = (root: string, rel: string): boolean => kept.clipboard?.mode === 'cut' && kept.clipboard.root === root && kept.clipboard.rel === rel;

function rowTitle(entry: DirEntry): string {
  return entry.type === 'file' && entry.viewable === false ? entry.relativePath + '\nOpen in default application' : entry.relativePath;
}

function twistie(isDir: boolean, open: boolean): string {
  if (!isDir) return '';
  return open ? env.PICONS.chevronDown(12) : env.PICONS.chevronRight(12);
}

function rowBase(tree: Tree, { entry, depth }: Row): RowBase {
  const { state, root } = tree;
  const isDir = entry.type === 'directory';
  const open = isDir && state.expanded.has(entry.relativePath);
  const cut = isCut(root, entry.relativePath);
  const activate = rowActivation(tree, entry, open);
  return {
    entry,
    isDir,
    open,
    cut,
    depth,
    ticked: state.selecting && state.picked.has(entry.relativePath),
    title: rowTitle(entry),
    twistie: twistie(isDir, open),
    icon: env.fileIconHtml(entry.name, { dir: isDir, open }),
    click: rowClick(tree, entry, activate),
    contextMenu: rowMenu(tree, entry),
    keyDown: rowKey(tree, entry, activate),
  };
}

export async function renderFileTree(project: Project, list: HTMLElement, state: FilesState): Promise<void> {
  const request = (state.renderRequest = (state.renderRequest || 0) + 1);
  const rows = await visibleEntries(project, state);
  if (!list.isConnected || state.renderRequest !== request) return;
  state.visibleRels = rows.map(({ entry }) => entry.relativePath);
  list.classList.toggle('is-selecting', state.selecting);
  const active = activeElementInPage();
  const focused = list.contains(active) ? active?.getAttribute('data-rel') : null;
  forgetTree(list);
  const note = listNote(project, state, rows.length);
  if (note !== null) {
    paintListNote(list, note);
    return;
  }
  const tree: Tree = { project, list, state, root: state.root };
  const paint: TreePaint = { state, rows: rows.map((row) => rowBase(tree, row)), selecting: state.selecting, selected: state.selected, refreshed: false };
  drawTree(list, paint);
  if (focused) focusRow(list, focused);
  refreshPickedCount(list, state);
}

export async function rerenderFilesTree(): Promise<void> {
  const project = env.selectedProject();
  const list = env.projectViewer?.querySelector<HTMLElement>('#ws-files-list');
  if (!project || !list?.isConnected) return;
  const state = filesState(project, list.dataset.root || currentFilesRoot(project));
  await renderFileTree(project, list, state);
  renderTimeline(project, state);
}
