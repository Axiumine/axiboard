// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Small twins of what the legacy page gives the run pages by bare name.
import * as AM from '../../../../../shared/src/actions-model';
import { formatRelative } from '../../pull-requests/commits-checks-helpers';

/** gitGraphFormatRelative (git-graph-render.js) for an ISO date; "" for no or a bad one. */
export function relative(iso: string | null | undefined, now: Date): string {
  const date = new Date(iso as string);
  if (!iso || Number.isNaN(date.getTime())) return '';
  return formatRelative(date, now);
}

export const plural = (n: number, word: string, many = `${word}s`): string => `${n} ${n === 1 ? word : many}`;

export { AM };
