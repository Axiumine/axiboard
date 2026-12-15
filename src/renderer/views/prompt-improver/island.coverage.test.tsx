// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Improve prompt window's island on prompt-improver.html (island.tsx): it mounts the window in the page's root, and
// does nothing on a page without one.
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('./PromptImprover', () => ({ PromptImproverWindow: () => <p>the improver window</p> }));

import { installPromptImproverWindow } from './island';

beforeEach(() => { document.body.innerHTML = ''; });
afterEach(() => { document.body.innerHTML = ''; });

describe('installPromptImproverWindow', () => {
  test('the window is mounted in the page\'s root', async () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="pi-window-root"></div>');
    await act(async () => { installPromptImproverWindow(); await Promise.resolve(); });
    expect(document.getElementById('pi-window-root')?.textContent).toBe('the improver window');
  });

  test('a page without the root gets nothing', () => {
    installPromptImproverWindow();
    expect(document.body.innerHTML).toBe('');
  });
});
