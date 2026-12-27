// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the coverage tests of the sidebar's Files tab (src/renderer/views/files/files-view.coverage-*.test.tsx) share:
// the page boundary of the tab and the question and alert helpers as mocks, a fresh copy of the module for each test
// (its state is the module's), the data main would answer, and the helpers that read the list it draws.
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import type { Mock } from 'vitest';
import { must } from './cov12-dom';
import { makePage, pageElement } from './cov12-files-page';
import type { FakeTabs, MockFilesPage } from './cov12-files-page';
import type { MenuItem } from '../../src/renderer/views/files/page';
import { unchecked } from '../stand-in';

const overlay = vi.hoisted(() => ({
  alertOnTarget: vi.fn<(message?: unknown) => void>(),
  confirmOnTarget: vi.fn<(message?: string) => boolean>(),
}));
vi.mock('../../src/renderer/ui/overlay-target', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/renderer/ui/overlay-target')>()),
  alertOnTarget: overlay.alertOnTarget,
  confirmOnTarget: overlay.confirmOnTarget,
}));
vi.mock('../../src/renderer/views/files/page', async () => {
  const { makePage: make } = await import('./cov12-files-page');
  return { page: make() };
});

export const { alertOnTarget, confirmOnTarget } = overlay;

type FilesView = typeof import('../../src/renderer/views/files/files-view');
/** The module under test, as the last `fresh()` loaded it. */
export let view: FilesView;
/** The page the tab reads, as the last `fresh()` set it. */
export let page: MockFilesPage;
type ApiName = 'getMemories' | 'getOpenedFiles' | 'listDrafts' | 'setFilePinned' | 'movePinnedFile' | 'setFilesProjectPinned' | 'movePinnedFilesProject' | 'removeOpenedFile' | 'revealFile' | 'openFileWindow' | 'readFileForPanel' | 'getDraft' | 'saveMemory' | 'saveFileForPanel' | 'addOpenedFiles';
/** window.api of the test: a mock for each call the tab makes. */
export let api: Record<ApiName, Mock>;

const base = (filePath: string): string => filePath.split('/').pop() ?? filePath;
export const file = (filePath: string, extra: object = {}) => ({
  filePath,
  filename: base(filePath),
  displayPath: filePath.slice(0, filePath.lastIndexOf('/')),
  modified: Date.UTC(2026, 0, 1),
  exists: true,
  ...extra,
});

export const AGENTS = {
  global: { files: [file('/home/me/.claude/CLAUDE.md')] },
  projects: [{ folder: 'demo', projectPath: '/work/demo', shortName: 'demo', files: [file('/work/demo/AGENTS.md'), file('/work/demo/schedule-daily.md')] }],
};
export const AGENTS_TWO = {
  global: { files: [] },
  projects: [
    { folder: 'demo', projectPath: '/work/demo', shortName: 'demo', files: [file('/work/demo/CLAUDE.md'), file('/work/demo/AGENTS.md')] },
    { folder: 'other', projectPath: '/work/other', shortName: 'other', files: [file('/work/other/CLAUDE.md')] },
  ],
};
export const OPENED = { opened: [file('/work/demo/src/a.ts'), file('/other/b.txt')], pinned: [file('/work/demo/AGENTS.md')], pinnedProjects: ['demo'] };
export const TWO_PINNED = { opened: [], pinned: [], pinnedProjects: ['demo', 'other'] };
export const NONE = { agents: { global: { files: [] }, projects: [] }, opened: { opened: [], pinned: [], pinnedProjects: [] } };
const PROJECTS = [{ id: 'p1', name: 'Demo', root: '/work/demo' }];

/** A fresh files-view over a fresh page, with the data main would answer (a default of its own for each). */
export async function fresh(over: { agents?: unknown; opened?: unknown } = {}): Promise<void> {
  vi.resetModules();
  view = await import('../../src/renderer/views/files/files-view');
  page = unchecked<MockFilesPage>((await import('../../src/renderer/views/files/page')).page);
  // The mocked module is made once: its members are swapped for new ones, so no test inherits another's answers.
  Object.assign(page, makePage());
  page.projects.mockReturnValue(PROJECTS);
  api.getMemories.mockResolvedValue(over.agents ?? AGENTS);
  api.getOpenedFiles.mockResolvedValue(over.opened ?? OPENED);
}

export const rows = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('#memory-content .memory-item'));
export const paths = (): (string | undefined)[] => rows().map((row) => row.dataset.filepath);
export const rowFor = (filePath: string): HTMLElement => must(rows().find((row) => row.dataset.filepath === filePath));
export const headerOf = (label: string): HTMLElement => must(Array.from(document.querySelectorAll<HTMLElement>('#memory-content .project-header')).find((el) => el.querySelector('.project-name')?.textContent === label));
export const labels = (menu: { items: MenuItem[] }): (string | undefined)[] => menu.items.map((item) => (item.sep ? '-' : item.label));
export const lastMenu = () => must(page.shown.at(-1));
export const item = (label: string): MenuItem => must(lastMenu().items.find((entry) => entry.label === label));
export const editor = (): FakeTabs => unchecked<FakeTabs>(Reflect.get(must(page.newEditorTabs.mock.results[0]), 'value'));
export const setPlatform = (platform: string): void => {
  Object.assign(window.api, { platform });
};
/** Lets the timers and promises of the module run, with the fake clock the harness sets. */
export const settle = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

// The listeners the module puts on the window: taken off after each test, so an old copy does not answer the next one.
const listening: [string, EventListenerOrEventListenerObject][] = [];

/** The hooks every test of the tab needs: a window.api, fake timers, and a clean page; call it at the top of the file. */
export function setUpFilesView(): void {
  beforeEach(() => {
    api = {
      getMemories: vi.fn(),
      getOpenedFiles: vi.fn(),
      listDrafts: vi.fn().mockResolvedValue([]),
      setFilePinned: vi.fn(),
      movePinnedFile: vi.fn(),
      setFilesProjectPinned: vi.fn(),
      movePinnedFilesProject: vi.fn(),
      removeOpenedFile: vi.fn(),
      revealFile: vi.fn(),
      openFileWindow: vi.fn().mockResolvedValue(true),
      readFileForPanel: vi.fn(),
      getDraft: vi.fn(),
      saveMemory: vi.fn(),
      saveFileForPanel: vi.fn(),
      addOpenedFiles: vi.fn(),
    };
    // The platform is a plain value of the api, not a call.
    Object.defineProperty(api, 'platform', { value: 'linux', writable: true, enumerable: true });
    Object.assign(window, { api: api });
    // Timers are the test's: what a copy of the module left pending does not run in the next test.
    vi.useFakeTimers();
    localStorage.clear();
    alertOnTarget.mockReset();
    confirmOnTarget.mockReset().mockReturnValue(true);
    pageElement('memory-content');
    const add = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      listening.push([type, listener]);
      add(type, listener, options);
    });
    HTMLElement.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    for (const [type, listener] of listening.splice(0)) window.removeEventListener(type, listener);
    vi.restoreAllMocks();
    cleanup();
    vi.useRealTimers();
    document.body.replaceChildren();
    Reflect.deleteProperty(window, 'api');
  });
}
