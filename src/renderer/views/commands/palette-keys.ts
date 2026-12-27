// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the Commands palette's search: choose a row, insert or run it,
// the next tab, and Escape, which first leaves the question asked, then closes
// the palette (in a window of its own it clears the search).
import type { CommandPaletteController, Palette } from './controller';

function escape(controller: CommandPaletteController, p: Palette): void {
  if (p.confirm) {
    p.confirm = null;
    controller.render(true);
    return;
  }
  if (!p.window) {
    controller.closeTool();
    return;
  }
  if (p.query) controller.setQuery('');
}

function choose(controller: CommandPaletteController, p: Palette, step: number): void {
  const count = controller.count();
  if (count) controller.select((p.selected + step + count) % count);
}

function nextTab(controller: CommandPaletteController, p: Palette, step: number): void {
  const ids = controller.tabs().map((tab) => tab.id);
  const next = ids.at((ids.indexOf(String(p.tab)) + step) % ids.length);
  if (next !== undefined) controller.pickTab(next);
}

export function paletteKey(controller: CommandPaletteController, event: KeyboardEvent): void {
  const p = controller.palette;
  if (!p) return;
  const mod = controller.host.isMac() ? event.metaKey : event.ctrlKey;
  const pick = mod ? 'run' : 'primary';
  const keys: Record<string, (() => void) | undefined> = {
    Escape: () => {
      escape(controller, p);
    },
    ArrowDown: () => {
      choose(controller, p, 1);
    },
    ArrowUp: () => {
      choose(controller, p, -1);
    },
    Enter: () => {
      void controller.act(p.confirm ? 'confirm' : pick);
    },
    Tab: p.query
      ? undefined
      : () => {
          nextTab(controller, p, event.shiftKey ? -1 : 1);
        },
  };
  const run = keys[event.key];
  if (!run) return;
  event.preventDefault();
  run();
}
