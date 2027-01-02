// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// open-menu.ts — opens a menu of the board under the button that was pressed.
import type { Kit } from '../board/kit';
import type { MenuEntry } from '../board/session/state';

export function openMenu(kit: Kit, button: Element, label: string, items: MenuEntry[]): void {
  const rect = button.getBoundingClientRect();
  const [x, y] = kit.engine.localAt(rect.left, rect.bottom + 4);
  kit.ui.setState({ popup: { kind: 'menu', at: { x, y }, label, items } });
}
