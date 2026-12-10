// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/commands/island.tsx (the palette's functions other areas called by their page-global names,
// and `commandPalette`), for the tests that drive a page by them (testing/page-names/README.md): published from what
// installCommandsIsland set up, so the production install runs first.
import { commandsMain, mainCommandPalette } from '../../../../src/renderer/views/commands/CommandPalette';
import { publishPalette } from './CommandPalette';

/** The functions called by name: the shell, the terminal manager, tiles, grid, overview. */
const CALLED_BY_NAME = [
  'initCommandCatalog', 'updateCommandCatalogButton', 'isCommandPaletteKey', 'sessionHasCommandCatalog',
  'openCommandPalette', 'closeCommandPalette',
] as const;

export function installCommandsIsland(target: Record<string, unknown> = window as unknown as Record<string, unknown>): void {
  const fns = commandsMain() as Record<string, unknown> | null;
  const controller = mainCommandPalette();
  if (!fns || !controller) return;
  for (const name of CALLED_BY_NAME) target[name] = fns[name];
  publishPalette(controller, target);
}
