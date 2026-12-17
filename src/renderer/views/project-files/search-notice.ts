// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/** What a replace answered: how much it changed, what it left alone, and whether it stopped before the end. */
interface ReplaceAnswer {
  replaced?: number;
  files?: number;
  skipped?: Array<{ path: string; reason: string }>;
  timedOut?: boolean;
}

const plural = (count: number | undefined, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/** The line the Search view shows after a replace. */
export function replaceNotice(answer: ReplaceAnswer): string {
  const skipped = answer.skipped ?? [];
  const why = skipped.map(x => x.path + ': ' + x.reason).slice(0, 3).join('; ');
  const left = skipped.length ? ` ${skipped.length} skipped (${why}).` : '';
  const stopped = answer.timedOut ? ' It took too long and stopped before the end: run it again for the rest.' : '';
  return `Replaced ${plural(answer.replaced, 'occurrence')} in ${plural(answer.files, 'file')}.${stopped}${left}`;
}
