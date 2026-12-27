// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Search view's results: a row for each file and each of its matches, what a click, a key
// and a right click on them do, and the match picked. What acts on the search is given by the
// view (search.tsx), so this module does not import it.
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { present } from '../../../common/present';
import { mountIsland } from '../../app/mount';
import { showContextMenu } from '../../ui/context-menu';
import { elementOf, isFocusable } from '../../ui/event-target';
import { fileIconHtml } from '../../ui/file-icons';
import { PICONS } from '../../ui/icons';
import { activeElementInPage } from '../sidebar/owner-document';
import { projectEntryPath } from '../viewer/file-actions';
import { SICONS } from './search-icons';
import { FILES_SEARCH_PAGE, searchCounts, searchMatchLine } from './search-model';
import type { SearchFile, SearchMatch, SearchState } from './search-model';
import { SearchResults } from './SearchParts';
import type { SearchResultsView, SearchRow } from './SearchParts';

/** What the rows do to the search they show. */
export interface ResultActions {
  repaint(): void;
  dismissFile(file: SearchFile): void;
  dismissMatch(file: SearchFile, match: SearchMatch): void;
  replace(files: SearchFile[]): Promise<void>;
  open(file: SearchFile, match: SearchMatch, row: HTMLElement): Promise<void>;
}

/** The results being painted. */
interface ResultsContext {
  list: HTMLElement;
  s: SearchState;
  root: string;
  actions: ResultActions;
  /** A result's file name and its folder, as the view reads them (their modules lead back to the tab). */
  nameOf: (path: string) => { name: string; dir: string };
}

/** What the results element shows: its rows, the next page's button and the match picked. */
interface ResultsPaint extends SearchResultsView {
  selectedKey: string | null;
}
const results = new WeakMap<Element, ResultsPaint>();

/** The paint of a results element, kept for the picks that follow, and its rows in a React root of its own (the match picked is marked). */
function drawResults(list: HTMLElement, paint: ResultsPaint): void {
  results.set(list, paint);
  const rows = paint.rows.map((row) => (row.kind === 'match' ? { ...row, selected: row.dataKey === paint.selectedKey } : row));
  mountIsland(list, <SearchResults rows={rows} more={paint.more} />, { sync: true });
}

/** The match opened is the one picked in the results. */
export function pickResult(row: HTMLElement | null | undefined): void {
  const list = row?.closest<HTMLElement>('.ws-search-results');
  const paint = list ? results.get(list) : undefined;
  if (list && paint && row) {
    paint.selectedKey = row.dataset.key ?? null;
    drawResults(list, paint);
  } else {
    // A row the view did not draw is only marked.
    row?.classList.add('selected');
  }
}

function moveDown(e: KeyboardEvent, row: HTMLElement): void {
  const next = row.nextElementSibling;
  if (next?.matches('[tabindex="0"]') && isFocusable(next)) {
    e.preventDefault();
    next.focus();
  }
}

/** Up from the first row returns to the query. */
function moveUp(e: KeyboardEvent, row: HTMLElement): void {
  const previous = row.previousElementSibling;
  e.preventDefault();
  if (previous && isFocusable(previous)) previous.focus();
  else row.closest('.ws-search')?.querySelector<HTMLElement>('.ws-search-input')?.focus();
}

/** The arrows go from row to row. True for an arrow, which does nothing else. */
function moveKey(e: KeyboardEvent, row: HTMLElement): boolean {
  if (e.key === 'ArrowDown') moveDown(e, row);
  else if (e.key === 'ArrowUp') moveUp(e, row);
  else return false;
  return true;
}

interface RowKeys {
  open: () => void;
  dismiss: () => void;
  toggle?: () => void;
}

const dismisses = (e: KeyboardEvent): boolean => e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey));

function keyAction(e: KeyboardEvent, { open, dismiss, toggle }: RowKeys): (() => void) | undefined {
  if (toggle && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return toggle;
  if (e.key === 'Enter' || e.key === ' ') return open;
  return dismisses(e) ? dismiss : undefined;
}

export function searchResultKey(e: KeyboardEvent, row: HTMLElement, keys: RowKeys): void {
  if (moveKey(e, row)) return;
  const action = keyAction(e, keys);
  if (!action) return;
  e.preventDefault();
  action();
}

const actOf = (e: { target: EventTarget }): string | undefined => present(elementOf(e.target), 'target').closest<HTMLElement>('.ws-search-act')?.dataset.act;

function showFileMenu({ s, root, actions }: ResultsContext, file: SearchFile, e: ReactMouseEvent<HTMLElement>): void {
  e.preventDefault();
  showContextMenu(
    [
      ...(s.showReplace ? [{ label: 'Replace All in File', icon: SICONS.replaceAll(14), onClick: () => actions.replace([{ path: file.path, matches: file.matches }]) }] : []),
      {
        label: 'Dismiss',
        icon: PICONS.x(13),
        onClick: () => {
          actions.dismissFile(file);
        },
      },
      { sep: true },
      { label: 'Copy Path', onClick: () => window.api.writeClipboard(projectEntryPath(root, file.path)) },
      { label: 'Copy Relative Path', onClick: () => window.api.writeClipboard(file.path) },
    ],
    { x: e.clientX, y: e.clientY },
  );
}

function fileRow(context: ResultsContext, file: SearchFile): SearchRow {
  const { list, s, actions } = context;
  const collapsed = s.collapsed.has(file.path);
  const { name, dir } = context.nameOf(file.path);
  const dataKey = `f:${file.path}`;
  const toggle = (): void => {
    if (s.collapsed.has(file.path)) s.collapsed.delete(file.path);
    else s.collapsed.add(file.path);
    actions.repaint();
    list.querySelector<HTMLElement>(`[data-key="${CSS.escape(dataKey)}"]`)?.focus();
  };
  const dismiss = (): void => {
    actions.dismissFile(file);
  };
  return {
    kind: 'file',
    dataKey,
    title: file.path,
    collapsed,
    name,
    dir,
    count: file.matches.length,
    chevron: collapsed ? PICONS.chevronRight(12) : PICONS.chevronDown(12),
    icon: fileIconHtml(name),
    replaceIcon: s.showReplace ? SICONS.replaceAll(14) : null,
    dismissIcon: PICONS.x(12),
    onClick: (e: ReactMouseEvent<HTMLElement>) => {
      const act = actOf(e);
      if (act === 'dismiss-file') dismiss();
      else if (act === 'replace-file') void actions.replace([{ path: file.path, matches: file.matches }]);
      else toggle();
    },
    onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => {
      searchResultKey(e.nativeEvent, e.currentTarget, { open: toggle, dismiss, toggle });
    },
    onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
      showFileMenu(context, file, e);
    },
  };
}

function matchRow({ s, actions }: ResultsContext, file: SearchFile, match: SearchMatch): SearchRow {
  const open = (item: HTMLElement): void => {
    void actions.open(file, match, item);
  };
  const dismiss = (): void => {
    actions.dismissMatch(file, match);
  };
  return {
    kind: 'match',
    dataKey: `m:${file.path}:${match.line}:${match.column}`,
    title: `${file.path}:${match.line}:${match.column + 1}`,
    selected: false,
    line: searchMatchLine(s, match),
    replaceIcon: s.showReplace ? SICONS.replaceOne(14) : null,
    dismissIcon: PICONS.x(12),
    onClick: (e: ReactMouseEvent<HTMLElement>) => {
      const act = actOf(e);
      if (act === 'dismiss') dismiss();
      else if (act === 'replace') void actions.replace([{ path: file.path, matches: [match] }]);
      else open(e.currentTarget);
    },
    onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => {
      searchResultKey(e.nativeEvent, e.currentTarget, {
        open: () => {
          open(e.currentTarget);
        },
        dismiss,
      });
    },
  };
}

/** The files and the matches to draw, up to the number shown. */
function resultRows(context: ResultsContext): { rows: SearchRow[]; drawn: number } {
  const { s } = context;
  const rows: SearchRow[] = [];
  let drawn = 0;
  for (const file of s.results?.files || []) {
    if (drawn >= s.shown) break;
    rows.push(fileRow(context, file));
    if (s.collapsed.has(file.path)) continue;
    const matches = file.matches.slice(0, s.shown - drawn);
    drawn += matches.length;
    rows.push(...matches.map((match) => matchRow(context, file, match)));
  }
  return { rows, drawn };
}

function moreButton({ s, actions }: ResultsContext, drawn: number): SearchResultsView['more'] {
  const total = searchCounts(s.results).matches;
  if (drawn >= total || drawn < s.shown) return null;
  return {
    label: `Show ${Math.min(FILES_SEARCH_PAGE, total - drawn)} more results`,
    onClick: () => {
      s.shown += FILES_SEARCH_PAGE;
      actions.repaint();
    },
  };
}

export function paintResultList(context: ResultsContext): void {
  const { list } = context;
  const active = activeElementInPage();
  const focusedKey = list.contains(active) ? active?.getAttribute('data-key') : null;
  const { rows, drawn } = resultRows(context);
  // Each paint of the results starts without a match picked, as the rows were made anew.
  drawResults(list, { rows, more: moreButton(context, drawn), selectedKey: null });
  if (focusedKey) list.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusedKey)}"]`)?.focus();
}
