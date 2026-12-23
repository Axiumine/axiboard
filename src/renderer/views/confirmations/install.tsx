// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions of sessions in the pages that show sessions: the main window,
// a project's and a session's own.
import { mountIsland } from '../../app/mount';
import { appendToPageBody } from '../../ui/overlay-target';
import { ConfirmationCards } from './ConfirmationCards';

/** Called by islands/index.tsx. */
export function installConfirmations(): void {
  const host = document.createElement('div');
  appendToPageBody(host);
  mountIsland(host, <ConfirmationCards />, { sync: true });
}
