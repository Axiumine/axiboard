// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Small twins of what the legacy page gives the run pages by bare name.
import * as AM from '../../../../../shared/src/actions-model';

/** gitGraphFormatRelative (git-graph-render.js). */
export function relative(iso: string | null | undefined, now: Date): string {
  const date = new Date(iso as string);
  if (!iso || Number.isNaN(date.getTime())) return '';
  const diffMs = now.getTime() - date.getTime();
  const abs = Math.abs(diffMs);
  const mins = Math.round(abs / 60000);
  const hours = Math.round(abs / 3600000);
  const days = Math.round(abs / 86400000);
  const suffix = diffMs >= 0 ? 'ago' : 'from now';
  if (abs < 45000) return 'just now';
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ${suffix}`;
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ${suffix}`;
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ${suffix}`;
  const months = Math.round(days / 30.4);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ${suffix}`;
  const years = Math.round(days / 365);
  return `${years} year${years === 1 ? '' : 's'} ${suffix}`;
}

export const plural = (n: number, word: string, many = `${word}s`): string => `${n} ${n === 1 ? word : many}`;

export { AM };
