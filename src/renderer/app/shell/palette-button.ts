// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command palette's button in the sidebar's strip (SidebarStrip.tsx): it opens the palette, and its tip says its keys as they
// are now. Set up with the app's shortcuts (app/shortcuts/install.ts); a window without the strip has no button.
import { followKeys } from '../shortcuts/bindings';
import { openCommandPalette } from '../../views/project-files/quick-open';

export function startPaletteButton(): void {
  const button = document.getElementById('command-palette-btn');
  if (!button) return;
  button.addEventListener('click', () => { openCommandPalette(); });
  followKeys('command-palette', (keys) => { button.dataset.tip = `Command palette${keys}`; });
}
