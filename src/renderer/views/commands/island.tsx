// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commands palette's islands: in index.html the palette under the terminal header (its functions, which the
// shell, the terminal manager, tiles, grid and overview call, are commandsMain()'s), in commands.html the whole window
// (CommandsWindow). (The names the legacy scripts called, which the tests still drive a page by, are
// testing/page-names/views/commands/island.ts.)
import * as React from 'react';
import { mountIsland } from '../../app/mount';
import { startShortcuts } from '../../app/shortcuts/bindings';
import { CommandPaletteHooked, CommandsWindow, setupCommandsMain } from './CommandPalette';
import { appendToPageBody } from '../../ui/overlay-target';

/** A container of its own at the end of the body (the palette itself is a portal into the body). */
function container(): HTMLElement {
  const el = document.createElement('div');
  el.hidden = true;
  appendToPageBody(el);
  return el;
}

/** index.html: the controller set up at once, the palette mounted. */
export function installCommandsIsland(): void {
  const { controller } = setupCommandsMain();
  mountIsland(container(), <CommandPaletteHooked controller={controller} />, { sync: true });
}

/** commands.html: the window, for the session in its address. */
export function installCommandsWindow(): void {
  void startShortcuts(); // the Commands shortcut, as the user has it
  mountIsland(container(), <CommandsWindow />);
}
