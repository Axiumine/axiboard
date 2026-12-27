// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/** What a replace answered: how much it changed, what it left alone, whether it stopped before the end, and whether a file was left in doubt. */
interface ReplaceAnswer {
  replaced?: number;
  files?: number;
  skipped?: Array<{ path: string; reason: string }>;
  timedOut?: boolean;
  lastFileUnsure?: boolean;
}

const plural = (count: number | undefined, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/** The line the Search view shows when nothing matches: what it did not look in. */
export function noResultsText(includeIgnored: boolean): string {
  return includeIgnored ? 'No results found. Check the files to include and to exclude.' : 'No results found. Files ignored by Git are not searched: turn on “Include ignored files” to look in them too.';
}

/** The line the Search view shows after a replace. */
export function replaceNotice(answer: ReplaceAnswer): string {
  const skipped = answer.skipped ?? [];
  const why = skipped
    .map((x) => x.path + ': ' + x.reason)
    .slice(0, 3)
    .join('; ');
  const left = skipped.length ? ` ${skipped.length} skipped (${why}).` : '';
  const stopped = answer.timedOut ? ' It took too long and stopped before the end: run it again for the rest.' : '';
  const unsure = answer.lastFileUnsure ? ' The file it was writing when it stopped may not have been written.' : '';
  return `Replaced ${plural(answer.replaced, 'occurrence')} in ${plural(answer.files, 'file')}.${stopped}${unsure}${left}`;
}
