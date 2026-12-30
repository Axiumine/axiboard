// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the History's table holds outside React (its columns and their drag, the graph's clip and width, the
// Find marks, the flashing row) and what it reads off its rows. table.tsx draws the table and re-exports what
// other modules use of this; nothing here asks the page or window.api.
import { useCallback, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { present } from '../../../common/present';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { gitGraphDrawCount, gitGraphNotify } from './root';
import type { GgRow, GgState, GgView } from './types';
import { closestFrom } from './view-values';

// --- Columns ---

export interface GgColumn {
  key: string;
  label: string;
  hideable: boolean;
  multiOnly?: boolean;
}

export const GG_COLUMNS: GgColumn[] = [
  // Only while several repositories are shown: the name of each row's repository, in its color.
  { key: 'repo', label: 'Repository', hideable: false, multiOnly: true },
  { key: 'graph', label: 'Graph', hideable: false },
  { key: 'description', label: 'Description', hideable: false },
  { key: 'date', label: 'Date', hideable: true },
  { key: 'author', label: 'Author', hideable: true },
  { key: 'commit', label: 'Commit', hideable: true },
];

/** Columns dragged since the tab was drawn: the table's width of the graph follows a drag even before the graph is measured. */
const draggedColumns = new WeakMap<object, Set<string>>();

export function gitGraphNoteColumnDrag(state: GgState, col: string): void {
  let cols = draggedColumns.get(state);
  if (!cols) {
    cols = new Set();
    draggedColumns.set(state, cols);
  }
  cols.add(col);
}

/** The columns dragged since the tab of `state` was drawn (undefined: none). */
export function gitGraphDraggedColumns(state: GgState): Set<string> | undefined {
  return draggedColumns.get(state);
}

/**
 * A drag of a column's edge: the column (and, for the graph and the
 * repositories, the table's width of it) follows the pointer; `settled` once it
 * is let go. The moves are heard on the document.
 */
export function gitGraphDragColumn(state: GgState, e: Pick<PointerEvent, 'preventDefault' | 'currentTarget' | 'clientX'>, col: string, settled: () => void): void {
  e.preventDefault();
  const cell = present(closestFrom(e.currentTarget, '.gg-th'), 'header cell of the column');
  const startX = e.clientX;
  const startWidth = cell.getBoundingClientRect().width;
  const onMove = (moveEvent: PointerEvent) => {
    state.columnWidths[col] = Math.max(30, startWidth + (moveEvent.clientX - startX));
    gitGraphNoteColumnDrag(state, col);
    // The header's cell and the table's --gg-graph-width / --gg-repo-col (GitGraphTableWrap) redraw.
    gitGraphNotify(state, 'columns');
  };
  const stops: (() => void)[] = [];
  const onUp = () => {
    for (const stop of stops) stop();
    settled();
  };
  stops.push(
    listenOnBothWindows('document', 'pointermove', onMove),
    listenOnBothWindows('document', 'pointerup', () => onUp()),
  );
}

// --- The graph over the rows ---

/** The graph's <svg> over the rows (one for the whole table) and the height of its clip. */
export interface GgGraphClip {
  svg: string;
  height: string;
}

const clipSetters = new WeakMap<Element, (clip: GgGraphClip | null) => void>();

/** Holds the setter of the graph's clip of the table body `tbody` (GitGraphTBody). */
export function gitGraphHoldGraphClip(tbody: Element, set: (clip: GgGraphClip | null) => void): void {
  clipSetters.set(tbody, set);
}

/** Draws the graph's clip at the top of the table's rows, before returning (nothing for a table that is not drawn by GitGraphTBody). */
export function gitGraphSetGraphClip(tbody: Element, clip: GgGraphClip | null): void {
  const set = clipSetters.get(tbody);
  if (set) flushSync(() => set(clip));
}

/** The graph's clip of the table body, drawn by gitGraphSetGraphClip; it lasts until the tab is drawn again. */
export function useGraphClip(draw: number) {
  const [clip, setClip] = useState<{ clip: GgGraphClip; draw: number } | null>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const hold = useCallback((el: HTMLDivElement | null) => {
    if (el) gitGraphHoldGraphClip(el, (next: GgGraphClip | null) => setClip(next ? { clip: next, draw: drawRef.current } : null));
  }, []);
  return { clip, hold };
}

/** The table's measured graph width (--gg-graph-width): set by gitGraphRowsDrawn once the rows are on screen. */
const graphWidthSetters = new WeakMap<Element, (width: number | null) => void>();

/** Holds the setter of the graph width of the table wrapper `el` (GitGraphTableWrap). */
export function gitGraphHoldGraphWidth(el: Element, set: (width: number | null) => void): void {
  graphWidthSetters.set(el, set);
}

const SVG_SIZE = { width: /\swidth="([^"]*)"/, height: /\sheight="([^"]*)"/ };

/** The width or height of the opening tag of an svg string. */
function svgAttribute(svg: string, name: keyof typeof SVG_SIZE): string | null {
  const open = /^<svg\b[^>]*>/.exec(svg)?.[0] ?? '';
  return SVG_SIZE[name].exec(open)?.[1] ?? null;
}

/** Where the rows are on screen, as the graph is drawn by it (nothing measured: the graph's own row height). */
export interface GgRowPlaces {
  rowY: number[] | null;
  height: number | undefined;
  bendHeight: number | undefined;
}

function measureRows(tbody: HTMLElement, count: number): GgRowPlaces {
  const rowY: number[] = [];
  let rowHeight = 0;
  tbody.querySelectorAll<HTMLElement>('.gg-row[data-row-index]').forEach((el) => {
    rowY[Number(el.dataset.rowIndex)] = el.offsetTop + el.offsetHeight / 2;
    rowHeight = rowHeight || el.offsetHeight;
  });
  if (rowY.length !== count || !rowY.some((y) => y > 0)) return { rowY: null, height: undefined, bendHeight: undefined };
  return { rowY, height: tbody.scrollHeight, bendHeight: rowHeight };
}

/** The graph's <svg> (`render`ed for where the `count` rows are) drawn over them, and the graph column's width. */
export function gitGraphDrawGraph(body: HTMLElement, tbody: HTMLElement, count: number, render: (places: GgRowPlaces) => string): void {
  if (!tbody.querySelectorAll('.gg-cell-graph').length) return;
  // One <svg> for the whole loaded window, absolutely positioned over
  // .gg-tbody (already `position: relative`) so it lines up with every
  // row's graph cell at once — each individual .gg-cell-graph stays an
  // empty placeholder that only reserves the column's width. Building a
  // second, separately-clipped copy of the full svg's markup per row
  // (every row repeating every other row's paths/circles) was O(rows²)
  // DOM nodes; this is O(rows).
  const svg = render(measureRows(tbody, count));
  // The clip (.gg-graph-clip) is decorative only: clicks and right-clicks fall through to the row underneath.
  gitGraphSetGraphClip(tbody, { svg, height: `${svgAttribute(svg, 'height')}px` });
  // The column fits the graph unless the user has resized it; either way the
  // clip keeps the lanes from ever drawing over the description text.
  const wrap = body.querySelector('.gg-table-wrap');
  const setWidth = wrap && graphWidthSetters.get(wrap);
  if (setWidth) flushSync(() => setWidth(Math.max(60, Number(svgAttribute(svg, 'width')) + 6)));
}

// --- Find marks and the flashing row ---

/** A row's Find mark (gitGraphApplyFindHighlight): one of the matches, or the current one. */
export type GgFindMark = 'match' | 'current';

/** Each tab's Find marks: what gitGraphApplyFindHighlight marked since the tab was last drawn. */
const findMarks = new WeakMap<object, Map<number, GgFindMark>>();

/** The Find marks of the tab of `state` (a draw of the tab starts them again: gitGraphClearFindMarks). */
export function gitGraphFindMarks(state: GgState): Map<number, GgFindMark> {
  let marks = findMarks.get(state);
  if (!marks) {
    marks = new Map();
    findMarks.set(state, marks);
  }
  return marks;
}

/** A draw of the tab draws every row anew, without the marks of an earlier search step. */
export function gitGraphClearFindMarks(state: GgState): void {
  findMarks.get(state)?.clear();
}

/** The row that flashes (H: the checked-out commit brought into view), in the tab's draw `draw`. */
const flashes = new WeakMap<object, { hash: string; draw: number }>();

/** Flashes the row at `index` for 900 ms (gg-flash), as long as the tab is not drawn again. */
export function gitGraphFlashRow(state: GgState, body: HTMLElement, index: number): void {
  const row = state.rows.find((_, at) => at === index);
  if (!row) return;
  const flash = { hash: row.hash, draw: gitGraphDrawCount(body) };
  flashes.set(state, flash);
  gitGraphNotify(state, 'flash');
  setTimeout(() => {
    const now = flashes.get(state);
    if (!now || now.hash !== flash.hash || now.draw !== flash.draw) return;
    flashes.delete(state);
    gitGraphNotify(state, 'flash');
  }, 900);
}

/** The commit whose row flashes in the tab's draw `draw`. */
export function gitGraphFlashing(state: GgState, draw: number): string | null {
  const flashing = flashes.get(state);
  return flashing && flashing.draw === draw ? flashing.hash : null;
}

// --- What is read off the rows ---

/** `view`: the data of the repository the avatar is for (its slice), the state's own by default. */
export function gitGraphAvatarsEnabled(state: GgState, view: GgView = state): boolean {
  const repoOverride = view.repoConfig?.fetchAvatars;
  if (repoOverride === true || repoOverride === false) return repoOverride;
  // The app's preference, which a state made before it was read does not have.
  const app: Partial<Pick<GgState, 'globalFetchAvatars'>> = state;
  return !!app.globalFetchAvatars;
}

export function gitGraphAvatarUrlFor(state: { avatarCache?: GgState['avatarCache'] | null } | null | undefined, email: string | null | undefined): string | null {
  if (!email) return null;
  return state?.avatarCache?.get(email.trim().toLowerCase()) ?? null;
}

/**
 * Whether `ancestorHash` is a (possibly indirect) parent of `descendantHash`,
 * walking `.parents` through whichever commits are currently loaded — the
 * only history available client-side. A pseudo-row (Uncommitted, a stash)
 * has its own single-parent link into the real graph, so it walks the same
 * way as any real commit.
 */
export function gitGraphIsAncestor(rows: readonly GgRow[] | null | undefined, ancestorHash: string, descendantHash: string): boolean {
  const byHash = new Map((rows || []).map((r) => [r.hash, r]));
  const seen = new Set<string>();
  const stack = [descendantHash];
  for (let current = stack.pop(); current !== undefined; current = stack.pop()) {
    if (seen.has(current)) continue;
    seen.add(current);
    const row = byHash.get(current);
    if (!row) continue;
    for (const parentHash of row.parents || []) {
      if (parentHash === ancestorHash) return true;
      stack.push(parentHash);
    }
  }
  return false;
}
