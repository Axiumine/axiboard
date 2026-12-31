// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the work of a branch is measured from: of the places these main branches say it left them, the latest one. The
// checks of a branch and the reviews of it ask git the same way.

export const DEFAULT_BASES = ['origin/HEAD', 'origin/main', 'origin/master', 'main', 'master'] as const;

/**
 * Whether what `ref` says of the start of the work counts. A local branch that is the one checked out (`current`), or
 * that holds the commit asked about (`commit`, '' for the work of the folder), says nothing of the main line.
 */
export function measuresFrom(ref: string, base: string, { current, commit }: { current: string; commit: string }): boolean {
  return ref.startsWith('origin/') || (ref !== current && base !== commit);
}
