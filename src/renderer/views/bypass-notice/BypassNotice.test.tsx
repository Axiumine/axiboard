// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notice that Claude runs in Bypass mode, at the foot of the projects list: in the main window alone, before the box
// that asks for a star, until the user answers or leaves the mode. None of its buttons writes the mode.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { unmountIsland } from '../../app/mount';
import { installStarIsland } from '../star/island';

const shell = vi.hoisted(() => ({ project: false, session: false }));
vi.mock('../../app/shell/state', async (orig) => ({
  ...(await orig<object>()),
  projectWindow: () => shell.project,
  sessionWindow: () => shell.session,
}));
const openSettingsPage = vi.hoisted(() => vi.fn());
vi.mock('../palette/settings-commands', () => ({ openSettingsPage }));

type SettingsChange = { settings?: Record<string, unknown> | null; changed?: string[] | null };
let tell: (change: SettingsChange) => void = () => {};
const api = {
  getBypassNotice: vi.fn<() => Promise<boolean>>(),
  endBypassNotice: vi.fn(() => Promise.resolve()),
  patchSetting: vi.fn(),
  getGithubStar: vi.fn(() => Promise.resolve('not-starred')),
  onGlobalSettingsChanged: (listener: typeof tell) => {
    tell = listener;
    return () => {
      tell = () => {};
    };
  },
};
const bar = (): HTMLElement => must(document.getElementById('donate-bar'));
const notice = (): HTMLElement | null => screen.queryByRole('region', { name: 'Claude runs in Bypass mode' });
const isShown = (): boolean => bar().classList.contains('due');
const settle = () => act(() => Promise.resolve());
async function page(): Promise<void> {
  document.body.innerHTML = '<div id="donate-bar"></div>';
  act(() => {
    installStarIsland();
  });
  await settle();
}
async function press(name: string): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name }));
  await settle();
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(shell, { project: false, session: false });
  api.getBypassNotice.mockResolvedValue(true);
  Object.assign(window, { api });
});
afterEach(() => {
  act(() => {
    unmountIsland(bar());
  });
  cleanup();
  document.body.innerHTML = '';
});

test('it says what the mode does and that nothing has changed, in the place of the box that asks for a star', async () => {
  await page();
  expect(isShown()).toBe(true);
  expect(notice()?.textContent).toContain('It runs every command and changes every file without asking.');
  expect(notice()?.textContent).toContain('Nothing has changed.');
  expect(screen.queryByText('Star on GitHub')).toBeNull();
});

test('Keep Bypass answers it, writes no setting, and leaves the place to the star', async () => {
  await page();
  await press('Keep Bypass');
  expect(api.endBypassNotice).toHaveBeenCalledTimes(1);
  expect(api.patchSetting).not.toHaveBeenCalled();
  expect(notice()).toBeNull();
  expect(isShown()).toBe(false);
  expect(screen.getByText('Star on GitHub')).toBeTruthy();
});

test('Review… opens the page of the settings with the mode, and the notice waits for an answer', async () => {
  await page();
  await press('Review…');
  expect(openSettingsPage).toHaveBeenCalledExactlyOnceWith('agents');
  expect(api.endBypassNotice).not.toHaveBeenCalled();
  expect(api.patchSetting).not.toHaveBeenCalled();
  expect(notice()).toBeTruthy();
});

test('it goes once the mode is another, and asks again for no other setting', async () => {
  await page();
  const asked = api.getBypassNotice.mock.calls.length;
  act(() => {
    tell({ settings: {}, changed: ['appTheme'] });
    tell({ settings: {} });
  });
  await settle();
  expect(api.getBypassNotice).toHaveBeenCalledTimes(asked);
  api.getBypassNotice.mockResolvedValue(false);
  act(() => {
    tell({ settings: { permissionMode: 'auto' }, changed: ['permissionMode'] });
  });
  await settle();
  expect(notice()).toBeNull();
  expect(isShown()).toBe(false);
});

test('without the bypass there is no notice, nor in a page that cannot ask', async () => {
  api.getBypassNotice.mockResolvedValue(false);
  await page();
  expect(notice()).toBeNull();
  expect(isShown()).toBe(false);
  act(() => {
    unmountIsland(bar());
  });
  Object.assign(window, { api: {} });
  await page();
  expect(notice()).toBeNull();
});

test.each(['project', 'session'] as const)('a %s window does not ask: it has no projects list', async (kind) => {
  shell[kind] = true;
  await page();
  expect(api.getBypassNotice).not.toHaveBeenCalled();
  expect(notice()).toBeNull();
});
