// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect } from 'react';

import { watchPaletteKey } from '../../modules/axiboard-window';
import { showPalette } from './store';

/**
 * Ctrl+Shift+P (or Cmd+Shift+P) on a keyboard attached to an Android device
 * (DeX, a tablet), when no view took it. On a computer: key.web.ts. An iPad has
 * the button only.
 */
export function usePaletteKey(): void {
  useEffect(() => watchPaletteKey(showPalette), []);
}
