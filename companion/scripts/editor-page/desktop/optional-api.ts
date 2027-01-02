// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the desktop's usage hints ask of the computer: the counts are the ones the app gave the page.
import type { UsageCount } from '../live-types';

let symbols: UsageCount[] = [];
const listeners = new Set<() => void>();

export const optionalApi = () => ({
  editorUsageCounts: () => Promise.resolve({ symbols }),
  onKnowledgeChanged: (heard: () => void) => {
    listeners.add(heard);
    return () => void listeners.delete(heard);
  },
});

export function showUsages(counts: UsageCount[]): void {
  symbols = counts;
  for (const heard of listeners) heard();
}
