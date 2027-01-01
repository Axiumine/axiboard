// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pinned row moved one step up or down, in the desktop's Opened files list and in Axiboard Server's.
//
// Shared with Axiboard Server: no DOM, no Node.

/** Where a pinned file goes when moved one step up (-1) or down (+1); null when it cannot. */
function pinnedStep(pinnedPaths: readonly string[], filePath: string, step: number): number | null {
  const from = pinnedPaths.indexOf(filePath);
  const to = from + step;
  if (from < 0 || to < 0 || to >= pinnedPaths.length) return null;
  return to;
}

/**
 * Where a pinned project or file goes when moved one step up or down among
 * those in sight (a file: among the pinned ones of its group): the index, among
 * all the pinned ones, of the neighbour it passes. Null when it cannot.
 */
function pinnedShownStep(allKeys: readonly string[], shownKeys: readonly string[], key: string, step: number): number | null {
  const to = pinnedStep(shownKeys, key, step);
  if (to === null) return null;
  const index = allKeys.indexOf(String(shownKeys[to]));
  return index < 0 || !allKeys.includes(key) ? null : index;
}

export { pinnedStep, pinnedShownStep };
