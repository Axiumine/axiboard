// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command palette's button in the sidebar's strip (palette-button.ts).
import { fireEvent } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({ opened: vi.fn(), keys: [] as ((keys: string) => void)[] }));
vi.mock('../../views/project-files/quick-open', () => ({ openCommandPalette: h.opened }));
vi.mock('../shortcuts/bindings', () => ({ followKeys: (_id: string, show: (keys: string) => void) => { h.keys.push(show); show(' (⇧⌘P)'); } }));

import { byId } from '../../../../testing/must';
import { startPaletteButton } from './palette-button';

beforeEach(() => { document.body.innerHTML = ''; h.opened.mockClear(); h.keys = []; });

test('a click opens the palette, and the tip says the keys it has now', () => {
  document.body.innerHTML = '<button id="command-palette-btn" data-tip="Command palette"></button>';
  startPaletteButton();
  const button = byId('command-palette-btn');
  expect(button.dataset.tip).toBe('Command palette (⇧⌘P)');
  h.keys[0]?.('');
  expect(button.dataset.tip).toBe('Command palette');
  fireEvent.click(button);
  expect(h.opened).toHaveBeenCalledOnce();
});

test('a window without the strip has no button to set up', () => {
  startPaletteButton();
  expect(h.keys).toEqual([]);
});
