// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pending jobs page: its words are @axiboard/shared/actions-pending-model; the columns kept are the phone's.

import { loadPrefs, savePrefs } from '@/store/prefs';
import { COLUMNS, DEFAULT_COLUMNS, type ColumnKey } from '@axiboard/shared/actions-pending-model';

export * from '@axiboard/shared/actions-pending-model';

const PREF = 'actionsPendingColumns';

/** The columns kept from an earlier visit; the defaults when there is none. */
export function loadColumns(): ColumnKey[] {
  const raw = loadPrefs()[PREF];
  const kept = COLUMNS.filter((c) => Array.isArray(raw) && raw.includes(c.key)).map((c) => c.key);
  return kept.length ? kept : DEFAULT_COLUMNS;
}

export function saveColumns(columns: ColumnKey[]) {
  savePrefs({ [PREF]: columns });
}
