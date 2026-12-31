// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a long press on a record of the history copies.
import * as Clipboard from 'expo-clipboard';

import type { SheetOption } from '@/components/Sheet';
import type { HistoryRow } from './history';

const copy = (text: string) => () => {
  Clipboard.setStringAsync(text).catch(() => {});
};

/** `hash` is git's own, without what tells the repositories of the list apart. The working tree has nothing to copy. */
export function copyOptions(row: Pick<HistoryRow, 'kind' | 'hash' | 'subject'>): SheetOption[] {
  if (row.kind === 'uncommitted') return [];
  return [
    { label: 'Copy commit hash', onPress: copy(row.hash) },
    { label: 'Copy subject', onPress: copy(row.subject) },
  ];
}
