// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { shell } from '@/shell/shell';

// On a computer: the app goes on with its window closed, in the tray (on a Mac,
// in the Dock), with its connection and its notifications (desktop/src/main.ts).

export const keepAliveAvailable = !!shell;
export const startsOnScreenOnly = false;

let work: (() => () => void) | null = null;
let stopWork: (() => void) | null = null;

export function registerKeepAliveWork(next: () => () => void): void {
  work = next;
}

export function startKeepAlive(text: string): boolean {
  if (!shell) return false;
  shell.keepRunning(text);
  stopWork ??= work?.() ?? null;
  return true;
}

export function updateKeepAlive(text: string): void {
  shell?.keepRunning(text);
}

export function stopKeepAlive(): void {
  stopWork?.();
  stopWork = null;
  shell?.keepRunning(null);
}
