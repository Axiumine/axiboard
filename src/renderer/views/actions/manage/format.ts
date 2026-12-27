// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words the Management pages share.
import { pageDeps } from '../page-deps';

export const plural = (n: number, word: string): string => {
  const many = `${word}s`;
  return `${n} ${n === 1 ? word : many}`;
};

/** actRelative: the tab's relative time (prRelative), or the day when the page has none. */
export function relative(iso: string | null | undefined, now: Date): string {
  return pageDeps.prRelative(iso, now);
}
