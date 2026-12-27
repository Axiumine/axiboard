// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Application, the Version row: what it says at each step of an update, and what its button does then.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { UpdaterState } from '../../../common/ipc/updater-api';
import { UpdateField } from './UpdateField';

const off = vi.fn();
const api = {
  getAppVersion: vi.fn(() => Promise.resolve('1.16.0')),
  getUpdaterState: vi.fn<() => Promise<UpdaterState>>(),
  updaterCheck: vi.fn(() => Promise.resolve()),
  updaterDownload: vi.fn(() => Promise.resolve()),
  updaterInstall: vi.fn(() => Promise.resolve()),
  onUpdaterEvent: vi.fn<(listener: (state: UpdaterState) => void) => () => void>(() => off),
};
const tell = (state: UpdaterState): void => {
  act(() => {
    api.onUpdaterEvent.mock.lastCall?.[0](state);
  });
};
const button = (): HTMLButtonElement => screen.getByRole('button');
const said = (): string => document.querySelector('.settings-description')?.textContent.trim() ?? '';
const link = (): HTMLAnchorElement | null => screen.queryByRole('link');

async function shown(state: UpdaterState): Promise<void> {
  api.getUpdaterState.mockResolvedValue(state);
  await act(async () => {
    render(<UpdateField />);
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  Reflect.set(window, 'api', api);
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
});

test('before the first check it has the version in use, and looks for a new one when asked', async () => {
  await shown({ mode: 'auto', phase: 'idle' });
  expect(said()).toBe('v1.16.0');
  expect(button().textContent).toBe('Check for Updates');
  fireEvent.click(button());
  expect(api.updaterCheck).toHaveBeenCalledTimes(1);
});

test('one button goes from the check to the restart', async () => {
  await shown({ mode: 'auto', phase: 'idle' });
  tell({ mode: 'auto', phase: 'checking' });
  expect([said(), button().textContent, button().disabled]).toEqual(['v1.16.0 — checking…', 'Check for Updates', true]);
  tell({ mode: 'auto', phase: 'current' });
  expect([said(), button().textContent, button().disabled]).toEqual(['v1.16.0 — up to date', 'Check for Updates', false]);

  tell({ mode: 'auto', phase: 'available', version: '1.17.0' });
  expect([said(), button().textContent]).toEqual(['v1.16.0 — v1.17.0 available Release notes', 'Download']);
  expect(link()?.href).toBe('https://github.com/Axiumine/axiboard/releases/tag/v1.17.0');
  fireEvent.click(button());
  expect(api.updaterDownload).toHaveBeenCalledTimes(1);

  tell({ mode: 'auto', phase: 'downloading', version: '1.17.0', percent: 41.6 });
  expect([said(), button().textContent, button().disabled]).toEqual(['v1.16.0 — downloading v1.17.0, 42%', 'Downloading…', true]);
  expect(link()).toBeNull();
  tell({ mode: 'auto', phase: 'downloading', version: '1.17.0' });
  expect(said()).toBe('v1.16.0 — downloading v1.17.0, 0%');

  tell({ mode: 'auto', phase: 'ready', version: '1.17.0' });
  expect([said(), button().textContent]).toEqual(['v1.16.0 — v1.17.0 ready, restart to update Release notes', 'Restart to Update']);
  fireEvent.click(button());
  expect(api.updaterInstall).toHaveBeenCalledTimes(1);

  tell({ mode: 'auto', phase: 'installing', version: '1.17.0' });
  expect([said(), button().textContent, button().disabled]).toEqual(['v1.16.0 — installing v1.17.0…', 'Restarting…', true]);
  expect(api.updaterCheck).not.toHaveBeenCalled();
});

test('a failure says why, with the page to download from, and lets the user look again', async () => {
  await shown({ mode: 'auto', phase: 'failed', version: '1.17.0', problem: 'GitHub did not answer.' });
  expect(said()).toBe('v1.16.0 — update failed. GitHub did not answer. Download page');
  expect(link()?.href).toBe('https://github.com/Axiumine/axiboard/releases/latest');
  fireEvent.click(button());
  expect(api.updaterCheck).toHaveBeenCalledTimes(1);
});

test('a copy that cannot replace itself opens the page of the new version', async () => {
  await shown({ mode: 'manual', phase: 'available', version: '1.17.0' });
  expect([said(), button().textContent]).toEqual(['v1.16.0 — v1.17.0 available Release notes', 'Open Download Page']);
  fireEvent.click(button());
  expect(api.updaterDownload).toHaveBeenCalledTimes(1);
});

test('a copy that does not update says so, and opens the releases', async () => {
  await shown({ mode: 'off', phase: 'idle' });
  expect([said(), button().textContent]).toEqual(['v1.16.0 — this copy does not update itself', 'Open Download Page']);
  fireEvent.click(button());
  expect(api.updaterDownload).toHaveBeenCalledTimes(1);
});

test('what the updater says before the first answer stays, and the row stops listening when it goes', async () => {
  const answers: ((state: UpdaterState) => void)[] = [];
  api.getUpdaterState.mockReturnValue(
    new Promise((resolve) => {
      answers.push(resolve);
    }),
  );
  render(<UpdateField />);
  tell({ mode: 'auto', phase: 'checking' });
  await act(async () => {
    answers[0]?.({ mode: 'auto', phase: 'idle' });
    await Promise.resolve();
  });
  expect(said()).toBe('v1.16.0 — checking…');
  cleanup();
  expect(off).toHaveBeenCalledTimes(1);
});
