// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Files tab keeps of each project's trees, and its Search view of each root. Types only, over the IPC's: the
// Projects view's state names them too, so this module imports nothing of the renderer.
import type { DirEntryAnswer, SearchFilesAnswer, TimelineAnswer, TimelineEntryAnswer } from '../../../common/ipc/types';

export type DirEntry = DirEntryAnswer;
export interface CachedListing {
  at: number;
  entries: DirEntry[];
  error: string | null;
}
export type TimelineEntry = TimelineEntryAnswer;
/** A commit as a row of the Timeline says it. */
export type TimelineItem = TimelineEntry & { meta: string };
export type TimelineData = TimelineAnswer;
export interface Timeline {
  rel: string;
  name: string;
  isDir: boolean;
  data: TimelineData | null;
  error: string | null;
  request: number;
  loading?: boolean;
}

/** What a root's tree keeps. */
export interface FilesState {
  root: string;
  expanded: Set<string>;
  selected: string | null | undefined;
  cache: Map<string, CachedListing>;
  timeline: Timeline | null;
  selecting: boolean;
  picked: Set<string>;
  visibleRels: string[];
  openRequest?: number;
  renderRequest?: number;
  cacheGeneration?: number;
  /** The Search view's state for the root (project-files-search.js). */
  search?: SearchState;
}

export interface FilesUi {
  root: string;
  roots: Map<string, FilesState>;
  view?: string;
  /** The folders' tabs show every row, not the first one only. */
  rootsOpen?: boolean;
  lastSearch?: Partial<SearchState>;
}

/** What a root's search keeps: the form, the results and the bookkeeping of the run. */
export interface SearchState {
  query: string;
  replace: string;
  matchCase: boolean;
  wholeWord: boolean;
  isRegex: boolean;
  preserveCase: boolean;
  include: string;
  exclude: string;
  includeIgnored: boolean;
  showReplace: boolean;
  showDetails: boolean;
  results: SearchFilesAnswer | null;
  error: string;
  notice: string;
  running: boolean;
  request: number;
  collapsed: Set<string>;
  shown: number;
  timer: ReturnType<typeof setTimeout> | null;
  pending?: boolean;
  focusOnRender?: boolean;
}
