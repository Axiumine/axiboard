// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session views ask of the Commands palette and the prompt improver (page-calls.ts): each call goes to the
// function the palette or the improver made, and does nothing while they are not made.
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { commandsMain, currentCommandPalette, improverMain } = vi.hoisted(() => ({
  commandsMain: vi.fn<() => Record<string, unknown> | null>(),
  currentCommandPalette: vi.fn<() => { anchor?: unknown } | null | undefined>(),
  improverMain: vi.fn<() => Record<string, unknown> | null>(),
}));
vi.mock('./CommandPalette', () => ({ commandsMain, currentCommandPalette }));
vi.mock('../prompt-improver/PromptImproverMain', () => ({ improverMain }));

import { closeCommandPalette, commandPaletteOpenAt, openCommandPalette, openPromptImprover, promptImproverMade, sessionCanImprove, sessionHasCommandCatalog } from './page-calls';
import { fieldsIn } from '../../../common/unknown-values';

beforeEach(() => {
  commandsMain.mockReset().mockReturnValue(null);
  currentCommandPalette.mockReset().mockReturnValue(null);
  improverMain.mockReset().mockReturnValue(null);
});

describe('before the palette and the improver are made', () => {
  test('every call does nothing and answers no', () => {
    const anchor = document.createElement('button');
    expect(commandPaletteOpenAt(anchor)).toBe(false);
    expect(() => {
      closeCommandPalette();
      openCommandPalette({ anchor });
      openPromptImprover({ anchor });
    }).not.toThrow();
    expect(sessionHasCommandCatalog({})).toBe(false);
    expect(promptImproverMade()).toBe(false);
    expect(sessionCanImprove({})).toBe(false);
  });

  test('functions that are missing from what was made count as not made', () => {
    commandsMain.mockReturnValue({});
    improverMain.mockReturnValue({});
    expect(sessionHasCommandCatalog({})).toBe(false);
    expect(promptImproverMade()).toBe(false);
    expect(sessionCanImprove({})).toBe(false);
    expect(() => {
      closeCommandPalette();
      openCommandPalette({ anchor: document.createElement('i') });
      openPromptImprover({ anchor: document.createElement('i') });
    }).not.toThrow();
  });
});

describe('the palette', () => {
  test('is open under the button it was opened from', () => {
    const anchor = document.createElement('button');
    currentCommandPalette.mockReturnValue({ anchor });
    expect(commandPaletteOpenAt(anchor)).toBe(true);
    expect(commandPaletteOpenAt(document.createElement('button'))).toBe(false);
  });

  test('opens, closes, and says whether a session has commands', () => {
    const open = vi.fn();
    const close = vi.fn();
    const has = vi.fn((session: unknown) => fieldsIn(session).runtime === 'claude');
    commandsMain.mockReturnValue({ openCommandPalette: open, closeCommandPalette: close, sessionHasCommandCatalog: has });
    const anchor = document.createElement('button');
    openCommandPalette({ anchor });
    closeCommandPalette();
    expect(open).toHaveBeenCalledWith({ anchor });
    expect(close).toHaveBeenCalledOnce();
    expect(sessionHasCommandCatalog({ runtime: 'claude' })).toBe(true);
    expect(sessionHasCommandCatalog({ runtime: 'other' })).toBe(false);
  });
});

describe('the prompt improver', () => {
  test('opens, and says whether it is made and whether it shows for a session', () => {
    const open = vi.fn();
    const can = vi.fn((session: unknown) => fieldsIn(session).runtime === 'claude');
    improverMain.mockReturnValue({ openPromptImprover: open, sessionCanImprove: can });
    const anchor = document.createElement('button');
    openPromptImprover({ anchor });
    expect(open).toHaveBeenCalledWith({ anchor });
    expect(promptImproverMade()).toBe(true);
    expect(sessionCanImprove({ runtime: 'claude' })).toBe(true);
    expect(sessionCanImprove({ runtime: 'codex' })).toBe(false);
  });
});
