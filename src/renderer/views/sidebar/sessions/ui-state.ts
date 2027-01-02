// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the list keeps beside the model: the state the old DOM-patching render carried from the elements on screen to
// their replacements (a collapsed header, an open "older" list, a row with a rename input), as a
// store keyed by the same ids. `sync` runs at the start of each render of the list: what is on
// screen keeps its state, what is new takes the model's, what left is forgotten (so it starts
// again when it returns).
import { flushSync } from 'react-dom';
import type { ShownModel } from './later';
import type { SessionRowData, SessionsListData } from './model';
import type { SidebarSession } from '../types';

/** A rename in progress: the input of a row. */
export interface RenameEntry {
  /** The session the rename was started on (the page's own record, as the legacy closure held it). */
  session: SidebarSession;
  /** The input's first value. */
  initial: string;
  /** Escape was pressed: losing the focus saves nothing. */
  cancelled: boolean;
}

/** The first state of what a render shows, by key (the model's). */
export interface Initials {
  collapsed: Map<string, boolean>;
}

/** The initial collapsed state of every header and slug group of a model. */
export function initialsOf(model: ShownModel): Initials {
  const collapsed = new Map<string, boolean>();
  for (const folder of model.folders || []) {
    collapsed.set('ph-' + folder.id, folder.collapsed);
    for (const wt of folder.worktrees) collapsed.set('ph-' + wt.id, wt.collapsed);
  }
  const addList = (items: SessionsListData | null | undefined): void => {
    for (const item of [...(items?.visible || []), ...(items?.older || [])]) {
      if (item.kind === 'slug') collapsed.set(item.id, !item.expanded);
    }
  };
  addList(model.flat);
  addList(model.later);
  for (const agent of model.agents ?? []) {
    collapsed.set('ph-' + agent.id, agent.collapsed);
    addList(agent.list);
  }
  for (const folder of model.folders || []) {
    addList(folder.list);
    for (const wt of folder.worktrees) addList(wt.list);
  }
  return { collapsed };
}

/** Drops from `kept` what is not among `keys` any more. */
function forgetGone(kept: Map<string, unknown>, keys: ReadonlySet<string>): void {
  for (const key of [...kept.keys()]) if (!keys.has(key)) kept.delete(key);
}

/** What a rename's input opens with, as the old input took it: empty for null, the word itself for undefined. */
function initialName(first: unknown): string {
  const word = String(first);
  return first === null ? '' : word;
}

export class SidebarUi {
  private version = 0;
  private readonly listeners = new Set<() => void>();
  /** Headers and slug groups: collapsed or not, as they are on screen. */
  private readonly collapsed = new Map<string, boolean>();
  /** "+ N older" lists, by folder key: open or not. */
  private readonly older = new Map<string, boolean>();
  readonly renaming = new Map<string, RenameEntry>();
  /** The rows left as they were when a rename began, until the next render. */
  readonly frozen = new Map<string, SessionRowData>();
  /** What a rename left in the summary: shown as typed until the next render. */
  readonly overrides = new Map<string, string>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => this.version;

  /** Tell the tree to draw again (always, even when the value is the same: a draw puts the DOM right). */
  bump(sync = false): void {
    this.version++;
    const notify = (): void => {
      for (const listener of [...this.listeners]) listener();
    };
    if (sync) flushSync(notify);
    else notify();
  }

  /** A render is about to draw `model`: forget what left the screen, start what is new. */
  sync(model: ShownModel): void {
    const initials = initialsOf(model);
    forgetGone(this.collapsed, model.keys);
    for (const [key, value] of initials.collapsed) if (!this.collapsed.has(key)) this.collapsed.set(key, value);
    forgetGone(this.older, model.keys);
    for (const key of model.keys) if (key.startsWith('older-') && !this.older.has(key)) this.older.set(key, false);
    // A row whose rename is still open stays as it was; every other one is drawn again.
    for (const id of [...this.renaming.keys()]) if (!model.ids.has('si-' + id)) this.renaming.delete(id);
    for (const id of [...this.frozen.keys()]) if (!this.renaming.has(id)) this.frozen.delete(id);
    this.overrides.clear();
  }

  isCollapsed(key: string): boolean {
    return this.collapsed.get(key) ?? false;
  }

  setCollapsed(key: string, value: boolean, sync = false): void {
    this.collapsed.set(key, value);
    this.bump(sync);
  }

  isOlderOpen(key: string): boolean {
    return this.older.get(key) ?? false;
  }

  setOlderOpen(key: string, value: boolean): void {
    this.older.set(key, value);
    this.bump();
  }

  /** The row's summary becomes an input; the row stays as it is until the next render. */
  beginRename(row: SessionRowData, session: SidebarSession): void {
    if (this.renaming.has(row.sessionId)) return;
    const first = session.name || session.aiTitle || session.summary;
    this.frozen.set(row.sessionId, row);
    this.renaming.set(row.sessionId, { session, initial: initialName(first), cancelled: false });
    this.bump();
  }

  /** The input is gone: the summary shows `text` as it is until the next render. */
  endRename(sessionId: string, entry: RenameEntry, text: string | null | undefined): void {
    if (this.renaming.get(sessionId) !== entry) return;
    this.renaming.delete(sessionId);
    this.overrides.set(sessionId, text ?? '');
    this.bump();
  }
}
