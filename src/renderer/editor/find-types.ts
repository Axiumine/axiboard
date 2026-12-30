// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the find and go-to-line bars (find.ts) work with.
import type { EditorView } from '@codemirror/view';
import type { ChangeSpec } from '@codemirror/state';
import type { DocumentMatch } from '../../../shared/src/text-search';

/** What is searched for in an editor: the regular expression, and the ranges it is limited to (Find in Selection). */
export interface SearchQuery {
  regex: RegExp;
  scope?: DocumentMatch[] | null | undefined;
}

/** The query in an editor's state, with the matches of its document. */
export interface SearchResult extends SearchQuery {
  scope: DocumentMatch[] | null;
  matches: DocumentMatch[];
}

/** A match in rendered text: its offsets in the text of the preview, and where it is in the DOM. */
export interface PreviewMatch extends DocumentMatch {
  range: Range;
}

/**
 * What the bar searches: an editor (editorTarget) or a rendered preview
 * (domTarget). Methods, so that a target may take its own kind of match.
 */
export interface FindTarget {
  view?: EditorView;
  canReplace(): boolean;
  seed(): string;
  scopeFromSelection(): DocumentMatch[] | null;
  setQuery(regex: RegExp | null, scope?: DocumentMatch[] | null): void;
  matches(): DocumentMatch[];
  selection(): DocumentMatch;
  activeIndex(matches: DocumentMatch[]): number;
  reveal(match: DocumentMatch): void;
  selectAll(matches: DocumentMatch[], main: number): void;
  text(): string;
  textOf(match: DocumentMatch): string;
  replace(changes: ChangeSpec, userEvent: string): void;
  large(): boolean;
  focus(): void;
  gotoLine(): void;
  save(): void;
  /** What the target left out of the search, said after the count (a preview that draws only part of its items). */
  note?(): string;
}

/** The options of the bar's buttons. */
export const FIND_OPTIONS = ['matchCase', 'wholeWord', 'isRegex', 'inSelection', 'preserveCase'] as const;
export type FindOption = (typeof FIND_OPTIONS)[number];

/** What opening the bar can be asked: replace shown, a query from the selection, the first match revealed, the focus in the bar. */
export interface OpenOptions {
  replace?: boolean;
  seed?: boolean;
  reveal?: boolean;
  focus?: boolean;
}

/** A find bar (createFindBar). */
export interface FindBar {
  open(opts?: OpenOptions): void;
  close(opts?: { focus?: boolean }): void;
  findNext(direction: number): void;
  useSelection(): void;
  isOpen(): boolean;
  bar: HTMLElement;
  refreshCount(): void;
  refresh(): void;
}

/** The go-to-line bar of an editor (createGotoLineBar). */
export interface GotoLineBar {
  open(): void;
  close(opts?: { focus?: boolean }): void;
}

/** The element an editor sits in, which keeps its bars. */
export interface BarHost extends HTMLElement {
  _cmSearchBar?: FindBar;
  _cmGotoLine?: GotoLineBar;
}
