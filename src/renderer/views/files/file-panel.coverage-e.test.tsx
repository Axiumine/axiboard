// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session file panel (file-panel.tsx), last part: a page where React draws nothing (the skeleton, the header's
// controls and a session's slot are not there after their mount), which the panel must not take for granted.
import { describe, expect, test, vi } from 'vitest';
import { setUpFilePanel } from '../../../../testing/page-doubles/cov12-file-panel';
import * as panel from './file-panel';

vi.mock('../../app/mount', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../app/mount')>()), mountIsland: vi.fn() }));

setUpFilePanel();

describe('a page where nothing is drawn', () => {
  test('the header gets no controls to place; the terminals still move into the split', () => {
    panel.initFilePanel();
    expect(document.getElementById('terminals')).toBeNull();
    expect(Array.from(document.querySelectorAll('#terminal-header-controls > *')).map((el) => el.id)).toEqual(['terminal-stop-btn']);
  });

  test('a session slot that did not render is an error, not a tab in no place', () => {
    panel.initFilePanel();
    expect(() => panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' })).toThrow('file panel: a session slot did not render');
  });
});
