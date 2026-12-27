// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Improve prompt window's island on prompt-improver.html (island.tsx): it mounts the window in the page's root, and
// does nothing on a page without one.
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('./PromptImprover', () => ({ PromptImproverWindow: () => <p>the improver window</p> }));

import { installPromptImproverWindow } from './island';
import { partly } from '../../../../testing/stand-in';

const api = { pauseShortcuts: vi.fn(() => Promise.resolve()), onShortcutsChanged: vi.fn(), getShortcuts: vi.fn(() => Promise.resolve({})) };

beforeEach(() => {
  document.body.innerHTML = '';
  vi.clearAllMocks();
  window.api = partly<typeof window.api>(api);
});
afterEach(() => {
  document.body.innerHTML = '';
  Reflect.deleteProperty(window, 'api');
});

describe('installPromptImproverWindow', () => {
  test("the window is mounted in the page's root", async () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="pi-window-root"></div>');
    await act(async () => {
      installPromptImproverWindow();
      await Promise.resolve();
    });
    expect(document.getElementById('pi-window-root')?.textContent).toBe('the improver window');
    // The user's shortcuts are asked for, so the improver's own key is the one they chose.
    expect(api.pauseShortcuts).toHaveBeenCalledWith(false);
    expect(api.getShortcuts).toHaveBeenCalledOnce();
  });

  test('a page without the root gets nothing', () => {
    installPromptImproverWindow();
    expect(document.body.innerHTML).toBe('');
  });
});
