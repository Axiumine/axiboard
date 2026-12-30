// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab's keyboard shortcuts (project-git-graph-view.js, lines
// 2828-2965): Cmd/Ctrl+F, H and S, the arrows that move between commits, and
// Escape.
//
// Deliberately avoids Cmd/Ctrl+Up/Down (already the app's shortcut for
// switching sessions — handleSessionNavKey in views/grid/grid-view.ts) and Cmd/Ctrl+R (taken
// by the app for reload, so the Refresh button carries no shortcut hint):
// every arrow-key branch below requires the *absence* of a modifier, so a
// Cmd/Ctrl+Arrow press is left untouched for the app's own handler and never
// double-fires. Plain Up/Down moves between commits when the details panel
// is open (Shift+Up/Down crosses to the other side of a fork/merge); with it
// closed, they scroll the table instead.
import type { GgBody, GgCtx, GgEdge, GgProject, GgState } from './types';
import { pageDeps } from './page-deps';
import { present } from '../../../common/present';
import { GG_ROW_HEIGHT } from './render';
import { gitGraphHandleEscapePriority, gitGraphIsEditableTarget } from './helpers';
import { gitGraphPaint } from './paint';
import { gitGraphCloseBranchesMenu } from './control-bar';
import { gitGraphCloseDetails, gitGraphOpenDetails, gitGraphToggleUncommittedMaximized } from './details';
import { gitGraphCloseDiffHost } from './file-view';
import { gitGraphFlashRow } from './table';
import { listenOnBothWindows } from '../sidebar/owner-document';

/** The edges of a row of the layout, which the neighbours follow. */
const edgesAt = (state: GgState, index: number): GgEdge[] => (state.layout[index] && state.layout[index].edges) || [];

/** The unsubscribe of the keydown listener each tab's state has bound (it is heard in both windows). */
const keydownStops = new WeakMap<object, () => void>();

export function gitGraphBindKeyboard(project: GgProject, state: GgState, body: GgBody): void {
  keydownStops.get(state)?.();
  keydownStops.delete(state);
  const ctx = { project, state, body };
  const handler = (e: KeyboardEvent): void => gitGraphHandleKey(ctx, e);
  state.keydownHandler = handler;
  keydownStops.set(
    state,
    listenOnBothWindows('document', 'keydown', (event: KeyboardEvent) => handler(event)),
  );
}

function gitGraphHandleKey(ctx: GgCtx, e: KeyboardEvent): void {
  if (!pageDeps.gitGraphStillActive(ctx.project) || !ctx.body.isConnected) return;
  if (gitGraphKeyIsElsewhere(e)) return;
  if (e.key === 'Escape') {
    gitGraphEscapeKey(ctx, e);
    return;
  }
  if (e.ctrlKey || e.metaKey) gitGraphCommandKey(ctx, e);
  else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !ctx.state.uncommittedMaximized) gitGraphArrowKey(ctx, e);
}

/** Whether what was pressed is inside an element matching `selector`. */
function keyIsInside(target: EventTarget | null, selector: string): boolean {
  const el: (EventTarget & Partial<Pick<Element, 'closest'>>) | null = target;
  return !!(el && typeof el.closest === 'function' && el.closest(selector));
}

/** Whether the History leaves this key to what it was pressed in. */
function gitGraphKeyIsElsewhere(e: KeyboardEvent): boolean {
  // The Compare popup over the History keeps the keys to itself.
  if (document.getElementById('gg-cmp-overlay')) return true;
  const escape = e.key === 'Escape';
  if (!escape && gitGraphIsEditableTarget(e.target)) return true;
  // Keys in the open file's viewer are the viewer's: its arrows, its search.
  // Esc still closes the file expanded over the window.
  // The file expanded over the window (#gg-diff-host) and any editor count as the viewer too.
  const inViewer = keyIsInside(e.target, '.gg-inline-diff-body, #gg-diff-host, .cm-editor');
  if (inViewer && !(escape && document.getElementById('gg-diff-host'))) return true;
  // The Uncommitted Changes' lists move with the arrows themselves; only
  // Escape is the History's there (back among the commits, then closed).
  return !escape && keyIsInside(e.target, '#gg-uncommitted');
}

function closeOpenMenu({ project, state, body }: GgCtx): boolean {
  if (state.branchesMenuOpen) {
    gitGraphCloseBranchesMenu(state);
    gitGraphPaint(project, state, body);
    return true;
  }
  if (pageDeps.openContextMenu()) {
    pageDeps.closeContextMenu();
    return true;
  }
  return false;
}

function closeOpenDetails({ project, state, body }: GgCtx): boolean {
  if (state.uncommittedMaximized) {
    gitGraphToggleUncommittedMaximized(project, state, body, false);
    return true;
  }
  if (state.detailsData) {
    gitGraphCloseDetails(project, state, body);
    return true;
  }
  return false;
}

function closeOpenFind({ project, state, body }: GgCtx): boolean {
  if (!state.findOpen) return false;
  state.findOpen = false;
  gitGraphPaint(project, state, body);
  return true;
}

function gitGraphEscapeKey(ctx: GgCtx, e: KeyboardEvent): void {
  if (document.getElementById('gg-diff-host')) {
    gitGraphCloseDiffHost();
    e.preventDefault();
    return;
  }
  const closed = gitGraphHandleEscapePriority({
    closeDialog: () => false, // real dialogs manage their own Escape handler
    closeMenu: () => closeOpenMenu(ctx),
    closeDetails: () => closeOpenDetails(ctx),
    closeFind: () => closeOpenFind(ctx),
  });
  if (closed) e.preventDefault();
}

/** Cmd/Ctrl with F (Find), H (the checked-out commit) or S (the next stash, Shift the previous). */
function gitGraphCommandKey({ project, state, body }: GgCtx, e: KeyboardEvent): void {
  if (e.key === 'f' || e.key === 'F') {
    e.preventDefault();
    state.findOpen = true;
    gitGraphPaint(project, state, body);
  } else if (e.key === 'h' || e.key === 'H') {
    e.preventDefault();
    gitGraphScrollToHead(project, state, body);
  } else if (e.key === 's' || e.key === 'S') {
    e.preventDefault();
    gitGraphScrollToStash(project, state, body, e.shiftKey ? -1 : 1);
  }
}

/** Up and Down: between commits while the record is open, else they scroll the table. */
function gitGraphArrowKey(ctx: GgCtx, e: KeyboardEvent): void {
  const dir = e.key === 'ArrowDown' ? 1 : -1; // Down toward parents/older, Up toward children/newer
  if (!ctx.state.detailsData) {
    const wrap = ctx.body.querySelector<HTMLElement>('.gg-table-wrap');
    if (wrap) wrap.scrollTop += dir * GG_ROW_HEIGHT;
    return;
  }
  e.preventDefault();
  gitGraphMoveDetailsFocus(ctx, dir, e.shiftKey ? 'alternate' : 'sameBranch');
}

/**
 * Same-branch parent/child of `hash`, via the loaded graph's own layout
 * edges rather than a fresh git query — `dir > 0` walks toward the parent
 * (the row's own 'same-lane' outgoing edge), `dir < 0` toward the child (an
 * earlier row whose 'same-lane' edge points back at this hash). Returns null
 * at a fork/merge with no plain same-lane edge in that direction, or when
 * `hash` isn't in the currently loaded window.
 */
export function gitGraphSameBranchNeighbor(state: GgState, hash: string, dir: number): string | null {
  // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- a commit's hash or a row's key, which is no secret
  const index = state.rows.findIndex((r) => r.hash === hash);
  if (index < 0) return null;
  if (dir > 0) {
    const edge = edgesAt(state, index).find((e) => e.style === 'same-lane');
    return edge ? edge.parentHash : null;
  }
  for (let i = index - 1; i >= 0; i--) {
    const hasEdge = edgesAt(state, i).some((e) => e.style === 'same-lane' && e.parentHash === hash);
    if (hasEdge) return present(state.rows[i], 'row above').hash;
  }
  return null;
}

/**
 * The *other* branch at a fork/merge touching `hash` — a 'branch-out' or
 * 'merge-in' edge instead of the plain 'same-lane' one gitGraphSameBranchNeighbor
 * follows. Same direction convention: `dir > 0` toward a parent, `dir < 0`
 * toward a child.
 */
export function gitGraphAlternateBranchNeighbor(state: GgState, hash: string, dir: number): string | null {
  // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- a commit's hash or a row's key, which is no secret
  const index = state.rows.findIndex((r) => r.hash === hash);
  if (index < 0) return null;
  if (dir > 0) {
    const edge = edgesAt(state, index).find((e) => e.style !== 'same-lane');
    return edge ? edge.parentHash : null;
  }
  for (let i = index - 1; i >= 0; i--) {
    const hasEdge = edgesAt(state, i).some((e) => e.style !== 'same-lane' && e.parentHash === hash);
    if (hasEdge) return present(state.rows[i], 'row above').hash;
  }
  return null;
}

/**
 * Moves the Commit Details/Comparison focus in response to an arrow key.
 * `sameBranch` follows gitGraphSameBranchNeighbor; `alternate` follows
 * gitGraphAlternateBranchNeighbor (the fork/merge's other side). Silently
 * does nothing when there's no current row or no neighbor in that direction
 * — never throws, so a keystroke at either end of the graph is a no-op
 * rather than an error.
 */
export function gitGraphMoveDetailsFocus({ project, state, body }: GgCtx, dir: number, mode: string): void {
  if (!state.selectedHash) return;
  const targetHash = mode === 'alternate' ? gitGraphAlternateBranchNeighbor(state, state.selectedHash, dir) : gitGraphSameBranchNeighbor(state, state.selectedHash, dir);
  if (!targetHash) return;
  const row = state.rows.find((r) => r.hash === targetHash);
  if (!row) return;
  state.selectedHash = targetHash;
  state.compareHash = null;
  gitGraphOpenDetails(project, state, body, row);
}

export function gitGraphScrollToHead(_project: GgProject, state: GgState, body: GgBody): void {
  const headRow = state.rows.findIndex((r) => r.isHead);
  if (headRow < 0) return;
  const el = body.querySelector(`.gg-tbody [data-row-index="${headRow}"]`);
  if (el) {
    el.scrollIntoView({ block: 'center' });
    gitGraphFlashRow(state, body, headRow);
  }
}

export function gitGraphScrollToStash(_project: GgProject, state: GgState, body: GgBody, dir: number): void {
  const stashRows = state.rows.map((r, i) => (r.kind === 'stash' ? i : -1)).filter((i) => i >= 0);
  if (!stashRows.length) return;
  const current = state.rows.findIndex((r) => r.hash === state.selectedHash);
  let next = dir > 0 ? stashRows.find((i) => i > current) : [...stashRows].reverse().find((i) => i < current);
  if (next === undefined) next = dir > 0 ? stashRows[0] : stashRows[stashRows.length - 1];
  const el = body.querySelector(`.gg-tbody [data-row-index="${next}"]`);
  if (el) el.scrollIntoView({ block: 'center' });
}
