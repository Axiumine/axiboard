// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// install.ts of the Files tab: its controls start at once on a page that has loaded, and when it has loaded on a page
// that has not; the note panel has nothing to start.
// Run: npx vitest run src/renderer/views/files/install.coverage.test.tsx
import { afterEach, expect, test, vi } from 'vitest';

const init = vi.hoisted(() => ({ initFilesView: vi.fn() }));
vi.mock('./files-view', () => ({ initFilesView: init.initFilesView, openFileInWindow: vi.fn() }));

import { installFiles, installNotePanel } from './install';

afterEach(() => {
  init.initFilesView.mockClear();
  vi.restoreAllMocks();
});

test('on a page that has loaded the controls start at once', () => {
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete');
  installFiles();
  expect(init.initFilesView).toHaveBeenCalledTimes(1);
});

test('on a page that is still loading they start when it has loaded, once', () => {
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
  installFiles();
  expect(init.initFilesView).not.toHaveBeenCalled();
  document.dispatchEvent(new Event('DOMContentLoaded'));
  document.dispatchEvent(new Event('DOMContentLoaded'));
  expect(init.initFilesView).toHaveBeenCalledTimes(1);
});

test('the note panel has nothing to start', () => {
  expect(() => {
    installNotePanel();
  }).not.toThrow();
});
