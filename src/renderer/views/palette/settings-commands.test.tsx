// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command palette's commands of Settings and of the window (settings-commands.ts).
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({ projectWindow: false, sessionWindow: false, toasts: [] as string[], opened: [] as string[] }));
vi.mock('../../app/shell/window-mode', () => ({ projectWindow: () => h.projectWindow, sessionWindow: () => h.sessionWindow }));
vi.mock('../git-changes/commit-dialog', () => ({
  gitCommitToast: (text: string) => {
    h.toasts.push(text);
  },
}));
vi.mock('../settings/SettingsPanel', () => ({
  settingsMain: () => ({
    openSettingsViewer: (scope: string) => {
      h.opened.push(scope);
      return Promise.resolve();
    },
  }),
}));
vi.mock('../files-common/keys', () => ({ filesKeyHint: (mac: string) => mac }));

import { must } from '../../../../testing/dom-query';
import { settingsCommands } from './settings-commands';
import { callsOf } from '../../../../testing/must';

const api = { patchSetting: vi.fn(() => Promise.resolve()), zoomPage: vi.fn(), compactDatabase: vi.fn() };
const command = (label: string) => must(settingsCommands().find((each) => each.label === label));

beforeEach(() => {
  Object.assign(h, { projectWindow: false, sessionWindow: false, toasts: [], opened: [] });
  Object.assign(window, { api });
  vi.clearAllMocks();
});
afterEach(() => {
  delete (window as { AppTheme?: unknown }).AppTheme;
});

test('a page of Settings opens on its tab, in the main window only', async () => {
  document.body.innerHTML = '<button id="sv-tab-editor"></button>';
  const clicked = vi.fn();
  document.getElementById('sv-tab-editor')?.addEventListener('click', clicked);
  expect(
    settingsCommands()
      .filter((each) => each.label.startsWith('Settings:'))
      .map((each) => each.label),
  ).toEqual(['Settings: Application', 'Settings: Claude Code', 'Settings: Notifications', 'Settings: Features', 'Settings: CLIs', 'Settings: Agents & Squads', 'Settings: Voice', 'Settings: Editor', 'Settings: Node Knowledge', 'Settings: Prompt improver', 'Settings: Installers', 'Settings: Shortcuts']);
  expect(await command('Settings: Editor').run()).toBe(true);
  expect(h.opened).toEqual(['global']);
  expect(clicked).toHaveBeenCalledOnce();
  expect(await command('Settings: Shortcuts').run()).toBe(false);
  h.projectWindow = true;
  expect(settingsCommands().some((each) => each.label.startsWith('Settings:'))).toBe(false);
  h.projectWindow = false;
  h.sessionWindow = true;
  expect(settingsCommands().some((each) => each.label.startsWith('Settings:'))).toBe(false);
});

test('the theme is a second choice: the default first, then every theme, applied and kept', async () => {
  const apply = vi.fn();
  const themes = await must(command('Change theme…').choices)();
  expect(themes[0]).toMatchObject({ label: 'Axiboard (default)', group: 'Theme', transient: true });
  expect(themes.some((theme) => theme.group === 'Community theme')).toBe(true);
  const dracula = must(themes.find((theme) => theme.id === 'theme:dracula'));
  await dracula.run();
  Object.assign(window, { AppTheme: { apply } });
  await dracula.run();
  expect(apply).toHaveBeenCalledWith('dracula');
  expect(api.patchSetting).toHaveBeenCalledWith('global', { appTheme: 'dracula' });
  expect(command('Change theme…').run()).toBeUndefined();
});

test('the zoom of the window, in, out and back, with the keys of the View menu', () => {
  expect(['Zoom in', 'Zoom out', 'Reset the zoom'].map((label) => command(label).keys)).toEqual(['⌘=', '⌘-', '⌘0']);
  for (const label of ['Zoom in', 'Zoom out', 'Reset the zoom']) command(label).run();
  expect(callsOf(api.zoomPage)).toEqual([[1], [-1], [0]]);
});

test('compacting the database says how it went', async () => {
  api.compactDatabase.mockResolvedValueOnce({ before: 200 * 1024 * 1024, after: 150 * 1024 * 1024 }).mockResolvedValueOnce({ error: 'busy' });
  await command('Compact the database').run();
  await command('Compact the database').run();
  expect(h.toasts[0]).toMatch(/MB/);
  expect(h.toasts[1]).toBe('The database was not compacted. busy');
});
