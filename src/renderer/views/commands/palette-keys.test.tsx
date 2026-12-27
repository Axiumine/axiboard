// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the palette's search (palette-keys.ts) that the palette's own
// tests (commands.golden, installers-tab) do not press: on a Mac, in a window of
// its own, and with nothing to act on.
import { beforeEach, expect, test, vi } from 'vitest';
import type { CatalogTab } from '../../../../shared/src/command-catalog-model';
import { partly } from '../../../../testing/stand-in';
import type { CommandPaletteController, Palette, PaletteHost } from './controller';
import { paletteKey } from './palette-keys';

const calls = { act: vi.fn(() => Promise.resolve()), setQuery: vi.fn(), select: vi.fn(), pickTab: vi.fn(), closeTool: vi.fn(), render: vi.fn() };
beforeEach(() => {
  vi.clearAllMocks();
});

type TabId = CatalogTab['id'];

function press(init: KeyboardEventInit, { palette = {}, isMac = false, rows = 3, tabs = ['commands', 'custom'] }: { palette?: Partial<Palette> | null; isMac?: boolean; rows?: number; tabs?: TabId[] } = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { cancelable: true, ...init });
  const controller = partly<CommandPaletteController>({
    ...calls,
    palette: palette && partly<Palette>({ query: '', selected: 0, tab: 'commands', window: false, ...palette }),
    host: partly<PaletteHost>({ isMac: () => isMac }),
    count: () => rows,
    tabs: () => tabs.map((id) => ({ id, label: id })),
  });
  paletteKey(controller, event);
  return event;
}

test('a key for a palette that closed does nothing', () => {
  expect(press({ key: 'Enter' }, { palette: null }).defaultPrevented).toBe(false);
  expect(calls.act).not.toHaveBeenCalled();
});

test('on a Mac it is Command that runs, elsewhere Control', () => {
  press({ key: 'Enter', metaKey: true }, { isMac: true });
  press({ key: 'Enter', ctrlKey: true }, { isMac: true });
  press({ key: 'Enter', metaKey: true });
  expect(calls.act.mock.calls).toEqual([['run'], ['primary'], ['primary']]);
});

test('in a window of its own Escape clears the search, and never closes it', () => {
  press({ key: 'Escape' }, { palette: { window: true, query: 'x' } });
  expect(calls.setQuery).toHaveBeenCalledWith('');
  expect(press({ key: 'Escape' }, { palette: { window: true } }).defaultPrevented).toBe(true);
  expect(calls.setQuery).toHaveBeenCalledTimes(1);
  expect(calls.closeTool).not.toHaveBeenCalled();
});

test('with no rows and no tabs there is nothing to go to', () => {
  press({ key: 'ArrowDown' }, { rows: 0 });
  press({ key: 'Tab' }, { tabs: [] });
  expect(calls.select).not.toHaveBeenCalled();
  expect(calls.pickTab).not.toHaveBeenCalled();
});

test('while something is searched Tab goes where it goes in any page, and a letter is written', () => {
  expect(press({ key: 'Tab' }, { palette: { query: 'x' } }).defaultPrevented).toBe(false);
  expect(press({ key: 'x' }).defaultPrevented).toBe(false);
});
