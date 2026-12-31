// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The start page in the main window's placeholder. A project's or a session's window keeps the sentence.
import { mountIsland } from '../../app/mount';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { followPlaceholderCover } from './reach';
import { StartPage } from './StartPage';

/** Called by islands/index.tsx. */
export function installStartPage(): void {
  const host = document.getElementById('start-page');
  if (!host || projectWindow() || sessionWindow()) return;
  mountIsland(host, <StartPage />);
  followPlaceholderCover();
}
