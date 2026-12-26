// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What state-data.equiv and data.equiv put in place of the painting side (paint, table, details, keyboard,
// watcher), and what those stand-ins record: [name, ...arguments after project/state/body].
export const log: unknown[][] = [];
export const holder: { compareBase: unknown } = { compareBase: null };

const norm = (a: unknown): unknown => (a && typeof a === 'object' ? JSON.parse(JSON.stringify(a)) : a);

export const stub = (name: string, skip: number) => (...args: unknown[]): unknown => {
  log.push([name, ...args.slice(skip).map(norm)]);
  return name === 'gitGraphCompareBase' ? holder.compareBase : undefined;
};

// The painting is recorded; the placeholder of a first load is the real one (a leaf module: paint.tsx re-exports it).
export const paintStandIns = async () => ({
  GitGraphReadingRepository: (await import('../../src/renderer/views/git-graph/reading')).GitGraphReadingRepository,
  gitGraphPaint: stub('gitGraphPaint', 3),
  gitGraphClearForSelection: stub('gitGraphClearForSelection', 1),
  gitGraphGoOn: () => {},
  gitGraphCatchUp: () => {},
});

export const tableStandIns = () => ({
  gitGraphCompareBase: stub('gitGraphCompareBase', 1),
  gitGraphCompareWithSelected: stub('gitGraphCompareWithSelected', 3),
  gitGraphSetSelecting: stub('gitGraphSetSelecting', 3),
  gitGraphToggleChecked: stub('gitGraphToggleChecked', 3),
});

export const detailsStandIns = () => ({
  gitGraphOpenDetails: stub('gitGraphOpenDetails', 3),
  gitGraphOpenFileDiff: stub('gitGraphOpenFileDiff', 3),
  gitGraphViewFileAtRevision: stub('gitGraphViewFileAtRevision', 3),
  gitGraphOpenUncommittedWindow: stub('gitGraphOpenUncommittedWindow', 3),
  gitGraphIsUncommittedOpen: () => false,
});

export const keyboardStandIns = () => ({ gitGraphBindKeyboard: stub('gitGraphBindKeyboard', 3) });
export const watcherStandIns = () => ({ gitGraphEnsureWatcherBound: stub('gitGraphEnsureWatcherBound', 0) });
