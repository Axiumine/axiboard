// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the improver asks of the main window's Commands palette (the seams of PromptImproverMain.tsx), with a palette and without one.
import { afterEach, describe, expect, test, vi } from 'vitest';

const stand = vi.hoisted(() => ({ palette: null as null | { target(): unknown; state(id: string): string; focusTerminal(id: string): void } }));

vi.mock('../commands/CommandPalette', async (original) => ({ ...(await original<Record<string, unknown>>()), mainCommandPalette: () => stand.palette }));

import { paletteCalls } from './PromptImproverMain';

afterEach(() => {
  stand.palette = null;
});

describe('with no palette', () => {
  test('there is no target, the CLI is idle, and focusing a terminal does nothing', () => {
    expect(paletteCalls.commandCatalogTarget()).toBeNull();
    expect(paletteCalls.commandCatalogState('s1')).toBe('idle');
    expect(() => {
      paletteCalls.focusCommandTerminal('s1');
    }).not.toThrow();
  });
});

describe('with a palette', () => {
  test('the target, the state of a session and the focus come from it', () => {
    const focusTerminal = vi.fn();
    stand.palette = { target: () => ({ sessionId: 's1' }), state: (id) => (id === 's1' ? 'busy' : 'idle'), focusTerminal };
    expect(paletteCalls.commandCatalogTarget()).toEqual({ sessionId: 's1' });
    expect(paletteCalls.commandCatalogState('s1')).toBe('busy');
    paletteCalls.focusCommandTerminal('s1');
    expect(focusTerminal).toHaveBeenCalledWith('s1');
  });

  test('a palette with no target gives none', () => {
    stand.palette = { target: () => undefined, state: () => 'idle', focusTerminal: vi.fn() };
    expect(paletteCalls.commandCatalogTarget()).toBeNull();
  });
});
