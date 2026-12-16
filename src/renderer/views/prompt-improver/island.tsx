// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Improve prompt window's islands: in index.html the overlay (its functions, which the shell, the terminal manager,
// grid, tiles and overview call, are improverMain()'s), in prompt-improver.html the whole window
// (PromptImproverWindow). (The names the legacy scripts called, which the tests still drive a page by, are
// testing/page-names/views/prompt-improver/island.ts.)
import * as React from 'react';
import { mountIsland } from '../../app/mount';
import { startShortcuts } from '../../app/shortcuts/bindings';
import { PromptImproverOverlay, setupPromptImproverMain } from './PromptImproverMain';
import { PromptImproverWindow } from './PromptImprover';
import { appendToPageBody } from '../../ui/overlay-target';

/** index.html: the controller set up at once, the overlay mounted. */
export function installPromptImproverIsland(): void {
  const { controller } = setupPromptImproverMain();
  const el = document.createElement('div');
  el.hidden = true;
  appendToPageBody(el);
  mountIsland(el, <PromptImproverOverlay controller={controller} />, { sync: true });
}

/** prompt-improver.html: the window, with the state the page handed over. */
export function installPromptImproverWindow(): void {
  void startShortcuts(); // the Improve prompt shortcut, as the user has it
  const root = document.getElementById('pi-window-root');
  if (root) mountIsland(root, <PromptImproverWindow />);
}
