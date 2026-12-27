// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The numbers of the sidebar's strip: over the icons of the lower row, as wide as
// they are, beside those of the upper one, and told by the version, the accounts and main's counts.
import { act, createElement } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mountIsland } from '../../app/mount';
import { claudeAccounts } from '../../state/claude-accounts';
import { Icon } from '../../ui/Icon';
import { countOpenFiles, followEditorFiles, openFilesSignature } from '../files/open-files';
import { refreshSidebarCounts } from './sidebar-counts';
import { setTabFigure, tabFigures } from './tab-figures';
import { installTabFigures, startTabFigures } from './TabFigures';
import { unchecked } from '../../../../testing/stand-in';

let systemOpenedFile: () => void = () => undefined;
const api = {
  getAppVersion: vi.fn(() => Promise.resolve('1.11.0')),
  getSidebarCounts: vi.fn((): Promise<unknown> => Promise.resolve({ plans: 48, openedFiles: ['/a.md', '/b.md'] })),
  onOpenedFilesChanged: (listener: () => void) => {
    systemOpenedFile = listener;
  },
};

const button = (selector: string): HTMLElement => unchecked<HTMLElement>(document.querySelector(selector));
const figure = (selector: string): string | undefined => button(selector).querySelector('.tab-figure')?.textContent;
const beside = (selector: string): string | undefined => button(selector).querySelector('.tab-number')?.textContent;
const account = (id: string) => ({ id, dir: id, label: id, signedIn: true });

beforeEach(() => {
  Reflect.set(window, 'api', api);
  document.body.innerHTML = `<div id="sidebar-tabs">
  <button class="sidebar-tab" data-tab="projects"><svg></svg></button><button class="sidebar-tab" data-tab="memory"><svg></svg></button>
  <button class="sidebar-tab" data-tab="plans"><svg></svg></button><button class="sidebar-tab" data-tab="stats"><svg></svg></button>
  <button id="global-settings-btn" class="sidebar-tab" aria-label="Global settings"></button></div>`;
  act(() => {
    mountIsland(button('#global-settings-btn'), createElement(Icon, { name: 'gear', size: 18 }), { sync: true });
  });
});

afterEach(() => {
  act(() => {
    tabFigures.set({});
    claudeAccounts.set([]);
  });
  followEditorFiles(() => []);
  countOpenFiles([]);
  tabFigures.set({});
  vi.clearAllMocks();
});

// First: no Files view has said yet which files the editors have open.
test('before the Files view starts, the dropped files alone are counted', async () => {
  await refreshSidebarCounts();
  expect(tabFigures.get()).toEqual({ plans: '48', files: '2' });
});

test('the version stands beside the gear, whose icon stays whole, and the button keeps its name', async () => {
  await act(() => startTabFigures());
  const gear = button('#global-settings-btn');
  expect(beside('#global-settings-btn')).toBe('1.11.0');
  expect(gear.querySelector('.tab-number')?.getAttribute('aria-hidden')).toBe('true');
  expect(gear.querySelector('.tab-figure')).toBeNull();
  expect(gear.style.getPropertyValue('--figure-side')).toBe('');
  expect(gear.querySelectorAll('svg')).toHaveLength(1);
  expect(gear.getAttribute('aria-label')).toBe('Global settings');
});

test('a short number leaves the icon at its sides, and goes with an empty text', async () => {
  await act(() => startTabFigures());
  act(() => {
    setTabFigure('projects', 3);
  });
  const projects = button('[data-tab="projects"]');
  expect(figure('[data-tab="projects"]')).toBe('3');
  expect(Number.parseFloat(projects.style.getPropertyValue('--figure-side'))).toBeGreaterThan(25);
  act(() => {
    setTabFigure('projects', '');
  });
  expect(projects.querySelector('.tab-figure')).toBeNull();
  expect(projects.style.getPropertyValue('--figure-side')).toBe('');
});

test('a number that stays the same tells nobody', () => {
  setTabFigure('sessions', 2);
  const before = tabFigures.getVersion();
  setTabFigure('sessions', '2');
  setTabFigure('tasks', '');
  expect(tabFigures.getVersion()).toBe(before);
});

test('Stats has the number of accounts, and none before they are known', async () => {
  await act(() => startTabFigures());
  expect(beside('[data-tab="stats"]')).toBeUndefined();
  act(() => {
    claudeAccounts.set([account('default'), account('/work')]);
  });
  expect(beside('[data-tab="stats"]')).toBe('2');
});

test("main's counts: the plans, and the dropped files with the ones open in an editor, each once", async () => {
  followEditorFiles(() => [
    { filePath: '/b.md', projectId: null },
    { filePath: '/c.ts', projectId: 9 },
  ]);
  await act(() => startTabFigures());
  await act(async () => {
    systemOpenedFile();
    await Promise.resolve();
  });
  expect(figure('[data-tab="plans"]')).toBe('48');
  expect(figure('[data-tab="memory"]')).toBe('3');
});

test('the same open files are the same in any order', () => {
  const files = [
    { filePath: '/b.md', projectId: null },
    { filePath: '/a.md', projectId: 9 },
  ];
  expect(openFilesSignature(files)).toBe(openFilesSignature([...files].reverse()));
  expect(openFilesSignature(files)).not.toBe(openFilesSignature(files.slice(1)));
});

test('a count that fails keeps the numbers there are', async () => {
  await refreshSidebarCounts();
  api.getSidebarCounts.mockRejectedValueOnce(new Error('closing'));
  await refreshSidebarCounts();
  expect(tabFigures.get()).toEqual({ plans: '48', files: '2' });
});

test('a page with no strip asks for nothing', async () => {
  document.body.innerHTML = '';
  await startTabFigures();
  expect(api.getAppVersion).not.toHaveBeenCalled();
});

test('installed, it starts once the page is parsed', async () => {
  installTabFigures();
  expect(beside('#global-settings-btn')).toBeUndefined();
  await act(async () => {
    window.dispatchEvent(new Event('DOMContentLoaded'));
    await Promise.resolve();
  });
  expect(beside('#global-settings-btn')).toBe('1.11.0');
});
