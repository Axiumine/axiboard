// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { AxiboardShell } from './contract';

declare global {
  interface Window {
    axiboardShell?: AxiboardShell;
  }
}

/** The Electron side, when the app runs in Axiboard Remote; null on a phone (and in a plain browser). */
export const shell: AxiboardShell | null = (typeof window !== 'undefined' && window.axiboardShell) || null;

/** The shell, where nothing works without it. */
export function needShell(): AxiboardShell {
  if (!shell) throw new Error('This needs Axiboard Remote, the app for computers');
  return shell;
}
