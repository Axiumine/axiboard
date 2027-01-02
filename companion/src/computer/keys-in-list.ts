// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useRef, type RefObject } from 'react';
import type { ViewInstance } from 'react-native';

/** Where the keys go when a list opens over the workspace, on a computer: keys-in-list.web.ts. A phone's reader finds the list by itself. */
export function useKeysInList(_tab: string | null, _isPinned: boolean): RefObject<ViewInstance | null> {
  return useRef<ViewInstance>(null);
}
