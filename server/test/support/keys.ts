// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Presses keys on OpenTUI's test renderer by the names KeyBinding uses.
import type { MockInput } from '@opentui/core/testing';

const SEQUENCES: Readonly<Record<string, string>> = { pageup: '\x1b[5~', pagedown: '\x1b[6~', home: '\x1b[H', end: '\x1b[F', delete: '\x1b[3~', space: ' ' };

/** 'j', 'return', 'escape', 'ctrl+s', 'shift+tab', 'down'. */
export function pressKey(input: MockInput, name: string): void {
  const parts = name.split('+');
  const key = parts.pop() || '+';
  const held = { ctrl: parts.includes('ctrl'), meta: parts.includes('alt'), shift: parts.includes('shift') };
  if (key === 'return') input.pressEnter(held);
  else if (key === 'escape') input.pressEscape(held);
  else if (key === 'tab') input.pressTab(held);
  else if (key === 'backspace') input.pressBackspace(held);
  else if (key === 'up' || key === 'down' || key === 'left' || key === 'right') input.pressArrow(key, held);
  else input.pressKey(SEQUENCES[key] ?? (held.shift && key.length === 1 ? key.toUpperCase() : key), held);
}
