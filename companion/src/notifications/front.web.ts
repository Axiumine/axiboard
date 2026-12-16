// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { shell } from '@/shell/shell';

// On a computer the app is in front while its window has the focus: beside
// another program's window it is in sight, and its notifications must come.

export const inFront = (): boolean => (shell ? shell.focused() : document.hasFocus());

export function onFront(listener: (front: boolean) => void): () => void {
  return shell ? shell.onFocus(listener) : () => {};
}
