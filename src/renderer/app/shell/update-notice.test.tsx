// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the main window says by itself of an update: the status bar's words, and the toast that asks to download a new
// version, then to restart into it.
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { byId } from '../../../../testing/must';
import type { UpdaterState } from '../../../common/ipc/updater-api';
import { unmountIsland } from '../mount';
import { statusBarView } from './StatusBar';
import { followUpdates, updateQuestion } from './update-notice';

const api = {
  onUpdaterEvent: vi.fn<(listener: (state: UpdaterState) => void) => () => void>(() => () => {}),
  updaterDownload: vi.fn(() => Promise.resolve()),
  updaterInstall: vi.fn(() => Promise.resolve()),
};
const tell = (state: Partial<UpdaterState>): void => {
  act(() => {
    api.onUpdaterEvent.mock.lastCall?.[0]({ mode: 'auto', phase: 'idle', ...state });
  });
};
const toast = (): HTMLElement => byId('update-toast');
const asks = (): string | null => (toast().classList.contains('hidden') ? null : toast().textContent);
const press = (id: string): void => {
  act(() => {
    document.getElementById(id)?.click();
  });
};
const status = (): string => statusBarView.get().updater;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  localStorage.clear();
  setApi(api);
  document.body.innerHTML = '<div id="update-toast" class="hidden"></div>';
  act(() => {
    followUpdates();
  });
});
afterEach(() => {
  act(() => {
    updateQuestion.set(null);
    unmountIsland(toast());
  });
  vi.runAllTimers();
  vi.useRealTimers();
  document.body.innerHTML = '';
  dropApi();
});

test('the status bar follows each step', () => {
  const said: [Partial<UpdaterState>, string][] = [
    [{ phase: 'checking' }, 'Checking for updates…'],
    [{ phase: 'available', version: '2.0.0' }, 'v2.0.0 available'],
    [{ phase: 'downloading', version: '2.0.0' }, 'Downloading v2.0.0… 0%'],
    [{ phase: 'downloading', version: '2.0.0', percent: 41.6 }, 'Downloading v2.0.0… 42%'],
    [{ phase: 'ready', version: '2.0.0' }, 'v2.0.0 ready — restart to update'],
    [{ phase: 'installing', version: '2.0.0' }, 'Installing v2.0.0…'],
    [{ phase: 'idle' }, 'Installing v2.0.0…'],
  ];
  for (const [state, words] of said) {
    tell(state);
    expect(status(), state.phase).toBe(words);
  }
});

test('"Up to date" goes after 3 seconds and "Update failed" after 5; what is said meanwhile stays', () => {
  tell({ phase: 'current' });
  expect(status()).toBe('Up to date');
  vi.advanceTimersByTime(3000);
  expect(status()).toBe('');
  tell({ phase: 'failed', problem: 'GitHub did not answer.' });
  expect(status()).toBe('Update failed');
  vi.advanceTimersByTime(4999);
  expect(status()).toBe('Update failed');
  tell({ phase: 'checking' });
  vi.advanceTimersByTime(5000);
  expect(status()).toBe('Checking for updates…');
});

test('a new version is offered, with its notes; Download takes the toast away until it is ready', () => {
  expect(asks()).toBeNull();
  tell({ phase: 'available', version: '2.0.0' });
  expect(asks()).toBe('New Version Availablev2.0.0 (release notes)DownloadLater');
  expect(toast().querySelector('a')?.href).toBe('https://github.com/Axiumine/axiboard/releases/tag/v2.0.0');
  press('update-restart-btn');
  expect(api.updaterDownload).toHaveBeenCalledTimes(1);
  expect(asks()).toBeNull();
  tell({ phase: 'downloading', version: '2.0.0', percent: 5 });
  expect(asks()).toBeNull();
  tell({ phase: 'ready', version: '2.0.0' });
  expect(asks()).toBe('New Version Readyv2.0.0 (release notes)RestartLater');
  press('update-restart-btn');
  expect(api.updaterInstall).toHaveBeenCalledTimes(1);
  expect(api.updaterDownload).toHaveBeenCalledTimes(1);
});

test('Later puts off that step of that version only', () => {
  tell({ phase: 'available', version: '2.0.0' });
  press('update-dismiss-btn');
  expect(asks()).toBeNull();
  tell({ phase: 'available', version: '2.0.0' });
  expect(asks()).toBeNull();
  tell({ phase: 'ready', version: '2.0.0' });
  expect(asks()).toContain('New Version Ready');
  press('update-dismiss-btn');
  tell({ phase: 'ready', version: '2.0.0' });
  expect(asks()).toBeNull();
  tell({ phase: 'available', version: '2.0.1' });
  expect(asks()).toContain('v2.0.1');
  expect(api.updaterDownload).not.toHaveBeenCalled();
  expect(api.updaterInstall).not.toHaveBeenCalled();
});

test('a copy that cannot replace itself offers the page of the new version', () => {
  tell({ mode: 'manual', phase: 'available', version: '2.0.0' });
  expect(asks()).toContain('Open Download Page');
  press('update-restart-btn');
  expect(api.updaterDownload).toHaveBeenCalledTimes(1);
});

test('a window without the toast still follows the updater', () => {
  act(() => {
    unmountIsland(toast());
  });
  document.body.innerHTML = '';
  followUpdates();
  tell({ phase: 'checking' });
  expect(status()).toBe('Checking for updates…');
  document.body.innerHTML = '<div id="update-toast"></div>';
});
