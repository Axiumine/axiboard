// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings page's controller: what opening it hides and shows, what closing it gives back, the answers it can do
// without, and what it follows. The neighbours are stand-ins (settings.scenarios.ts).
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { body, dropPage, flushAll, resetPage, stubs, w } from './settings.scenarios';

vi.mock('../project-page/routing', async () => (await import('./settings.scenarios')).factories.routing());
vi.mock('../overview/overview', async () => (await import('./settings.scenarios')).factories.overview());
vi.mock('../../app/shell/projects', async () => (await import('./settings.scenarios')).factories.projects());
vi.mock('../knowledge/agents', async () => (await import('./settings.scenarios')).factories.agents());

import { SettingsController, setupSettings, settingsMain } from './SettingsPanel';
import { openSessions } from '../../app/shell/state';

beforeEach(() => { resetPage(); });
afterEach(() => { dropPage(); vi.restoreAllMocks(); });

const display = (id: string): string => (document.getElementById(id) as HTMLElement).style.display;

test('opening the global settings hides the other pages, shows the viewer and names it', async () => {
  const controller = new SettingsController(body());
  await act(() => controller.openSettingsViewer('global'));
  expect(display('settings-viewer')).toBe('flex');
  expect(document.getElementById('settings-viewer-title')?.textContent).toBe('Global Settings — Global');
  for (const id of ['placeholder', 'terminal-area', 'plan-viewer', 'stats-viewer', 'memory-viewer', 'jsonl-viewer', 'process-viewer']) expect(display(id)).toBe('none');
  expect(stubs.hideProjectChrome).toHaveBeenCalledTimes(1);
  const viewer = document.getElementById('settings-viewer') as HTMLElement;
  expect(viewer.dataset.scope).toBe('global');
  expect(viewer.dataset.projectPath).toBe('');
  expect(body().querySelector('.settings-form')).not.toBeNull();
  controller.dispose();
});

test('a folder\'s settings are named by its path and read with the global ones', async () => {
  const api = w.api as NonNullable<typeof w.api>;
  const controller = new SettingsController(body());
  await act(() => controller.openSettingsViewer('project', '/home/u/demo'));
  expect(document.getElementById('settings-viewer-title')?.textContent).toBe('Folder Settings — u/demo');
  expect(api.getSetting).toHaveBeenCalledWith('project:/home/u/demo');
  expect(api.getSetting).toHaveBeenCalledWith('global');
  expect(api.getHarnesses).not.toHaveBeenCalled();
  expect((document.getElementById('settings-viewer') as HTMLElement).dataset.projectPath).toBe('/home/u/demo');
  expect(body().querySelector('.settings-tabs')).toBeNull();
  controller.dispose();
});

test('settings that cannot be read are an empty page: the app\'s defaults, harnesses and shell profiles are left out', async () => {
  const api = w.api as NonNullable<typeof w.api>;
  api.getSetting?.mockResolvedValue(null);
  api.getEffectiveSettings?.mockRejectedValue(new Error('no'));
  api.getHarnesses?.mockRejectedValue(new Error('no'));
  api.getShellProfiles?.mockRejectedValue(new Error('no'));
  const controller = new SettingsController(body());
  await act(() => controller.openSettingsViewer('global'));
  expect(body().querySelector('#sv-app-theme')).not.toBeNull();
  expect(body().querySelectorAll('.sv-harness-toggle')).toHaveLength(0);
  expect(body().querySelectorAll('#sv-shell-profile option')).toHaveLength(1);
  api.getEffectiveSettings?.mockResolvedValue(null);
  await act(() => controller.openSettingsViewer('project', '/p'));
  controller.dispose();
});

test('a page whose open was overtaken is not drawn: by another open, or by closing', async () => {
  const controller = new SettingsController(body());
  const api = w.api as NonNullable<typeof w.api>;
  let release: (value: unknown) => void = () => {};
  api.getEffectiveSettings?.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
  const slow = controller.openSettingsViewer('global');
  const fast = controller.openSettingsViewer('global');
  await act(async () => { await fast; });
  const drawn = body().querySelector('.settings-form');
  await act(async () => { release({}); await slow; });
  expect(body().querySelector('.settings-form')).toBe(drawn);

  let late: (value: unknown) => void = () => {};
  api.getHarnesses?.mockReturnValueOnce(new Promise((resolve) => { late = resolve; }));
  const opening = controller.openSettingsViewer('global');
  await flushAll(12);
  controller.closeSettingsViewer();
  await act(async () => { late([]); await opening; });
  expect(body().querySelector('.settings-form')).toBe(drawn);
  controller.dispose();
});

test('closing gives the page back: the covered overview, the session shown, the grid or the placeholder', async () => {
  const controller = new SettingsController(body());
  await act(() => controller.openSettingsViewer('global'));

  stubs.reopenCoveredOverview.mockReturnValue(true);
  controller.closeSettingsViewer();
  expect(display('settings-viewer')).toBe('none');
  expect(display('placeholder')).toBe('none');
  stubs.reopenCoveredOverview.mockReturnValue(false);

  sessionStorage.setItem('activeSessionId', 's1');
  openSessions.set('s1', {} as never);
  controller.closeSettingsViewer();
  expect(display('terminal-area')).toBe('');
  expect(display('terminal-header')).toBe('');

  (document.getElementById('terminal-area') as HTMLElement).style.display = 'none';
  (document.getElementById('terminal-header') as HTMLElement).style.display = 'none';
  sessionStorage.setItem('activeSessionId', 'gone');
  localStorage.setItem('gridViewActive', '1');
  controller.closeSettingsViewer();
  expect(display('terminal-area')).toBe('');
  expect(display('terminal-header')).toBe('none');

  (document.getElementById('terminal-area') as HTMLElement).style.display = 'none';
  localStorage.removeItem('gridViewActive');
  sessionStorage.removeItem('activeSessionId');
  controller.closeSettingsViewer();
  expect(display('placeholder')).toBe('');
  expect(display('terminal-area')).toBe('none');
  controller.dispose();
});

test('the controller follows the settings and the knowledge changes through the api, or nothing without them', async () => {
  const api = w.api as NonNullable<typeof w.api>;
  const offSettings = vi.fn();
  const offKnowledge = vi.fn();
  api.onGlobalSettingsChanged = vi.fn(() => offSettings);
  api.onKnowledgeChanged = vi.fn(() => offKnowledge);
  const controller = new SettingsController(body());
  await act(() => controller.openSettingsViewer('global'));
  expect(api.onGlobalSettingsChanged).toHaveBeenCalledTimes(1);
  expect(api.onKnowledgeChanged).toHaveBeenCalledTimes(1);
  controller.closeSettingsViewer();
  expect(offSettings).toHaveBeenCalledTimes(1);
  expect(offKnowledge).toHaveBeenCalledTimes(1);
  controller.dispose();

  delete api.onGlobalSettingsChanged;
  delete api.onKnowledgeChanged;
  const bare = new SettingsController(body());
  await act(() => bare.openSettingsViewer('global'));
  bare.closeSettingsViewer();
  bare.dispose();
  delete w.api;
  expect(() => new SettingsController(body()).changes.stop()).not.toThrow();
});

test('disposing a controller that never opened does nothing', () => {
  expect(() => new SettingsController(body()).dispose()).not.toThrow();
});

test('set up on the page, the settings open through the published functions, and Licenses… of the app menu opens the dialog', async () => {
  const api = w.api as NonNullable<typeof w.api>;
  expect(settingsMain()).toBeNull();
  api.licenseDocuments = { list: vi.fn().mockResolvedValue([]), read: vi.fn(), open: vi.fn(), onShow: vi.fn() };
  api.getAppVersion = vi.fn().mockResolvedValue('1.2.3');
  const controller = setupSettings();
  const main = settingsMain();
  expect(main).not.toBeNull();
  expect(api.licenseDocuments.onShow).toHaveBeenCalledWith(controller.licenses.open);
  await act(() => main?.openSettingsViewer('global') as Promise<void>);
  expect(display('settings-viewer')).toBe('flex');
  main?.closeSettingsViewer();
  expect(display('settings-viewer')).toBe('none');
  await act(() => main?.openLicensesDialog() as Promise<void>);
  expect(controller.licenses.snap.open).toBe(true);
  controller.licenses.close();
  controller.dispose();

  delete api.licenseDocuments;
  setupSettings().dispose();
  delete w.api;
  setupSettings().dispose();
});

test('a page drawn before the head script made the accent colour has no accent field', async () => {
  resetPage({}, { accent: false });
  const controller = new SettingsController(body());
  await act(() => controller.openSettingsViewer('global'));
  expect(body().querySelector('#sv-accent-field')).toBeNull();
  controller.dispose();
});
