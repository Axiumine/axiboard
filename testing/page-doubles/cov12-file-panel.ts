// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the coverage tests of the session file panel (src/renderer/views/files/file-panel.coverage-*.test.tsx) share: the
// panel's page boundary (file-panel-page.ts) as mocks, a stand-in for the session's EditorTabs and its viewers, the
// window.api the panel calls, and the page it is built into (a terminal area with its header controls).
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import type { PanelFileData } from '../../src/renderer/views/files/file-panel';
import { resetFilePanel } from '../../src/renderer/views/files/file-panel';
import { FakeEditorTabs, panelPage, viewers, world } from './cov12-file-panel-page';

const overlay = vi.hoisted(() => ({ alertOnTarget: vi.fn<(message?: unknown) => void>() }));
vi.mock('../../src/renderer/ui/overlay-target', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/renderer/ui/overlay-target')>()),
  alertOnTarget: overlay.alertOnTarget,
}));
vi.mock('../../src/renderer/views/files/file-panel-page', async () => ({ page: (await import('./cov12-file-panel-page')).panelPage }));

export const { alertOnTarget } = overlay;

/** The callbacks the panel registered for the main process's messages, by name. */
export type IpcName = 'openDiff' | 'openFile' | 'closeAllDiffs' | 'closeTab' | 'diffResolved';
export const ipc: Partial<Record<IpcName, (...args: never[]) => unknown>> = {};

/** window.api of a test: the calls the panel makes, and the registrations it asks. */
export function panelApi() {
  const register = (name: IpcName) =>
    vi.fn((callback: (...args: never[]) => unknown) => {
      ipc[name] = callback;
    });
  return {
    platform: 'linux',
    mcpDiffResponse: vi.fn<(sessionId: string, diffId: string, action: string, content: string | null) => unknown>(() => true),
    saveFileForPanel: vi.fn<(path: string, content: string, options?: { expectedVersion?: string }) => Promise<{ ok?: boolean; error?: string; code?: string; version?: string } | null>>(() => Promise.resolve({ ok: true })),
    readFileForPanel: vi.fn<(path: string) => Promise<PanelFileData>>(() => Promise.resolve({ ok: true, content: 'text' })),
    readProjectFile: vi.fn<(root: string, relativePath: string) => Promise<PanelFileData>>(() => Promise.resolve({ ok: true, content: 'text', filePath: '/p/a.md' })),
    listProjectDirectory: vi.fn<(root: string, relativePath: string) => Promise<{ ok?: boolean; error?: string; entries?: unknown[] }>>(() => Promise.resolve({ ok: true, entries: [] })),
    getDraft: vi.fn<(path: string) => { base?: string } | null>(() => null),
    onMcpOpenDiff: register('openDiff'),
    onMcpOpenFile: register('openFile'),
    onMcpCloseAllDiffs: register('closeAllDiffs'),
    onMcpCloseTab: register('closeTab'),
    onMcpDiffResolved: register('diffResolved'),
  };
}
export type PanelApi = ReturnType<typeof panelApi>;
export let api: PanelApi;

/** The page the panel is built into: the terminal area with its terminals, and the header's controls with a stop button. */
export function buildPage(): void {
  document.body.innerHTML = '';
  const area = document.createElement('div');
  area.id = 'terminal-area';
  const terminals = document.createElement('div');
  terminals.id = 'terminals';
  area.append(terminals);
  const controls = document.createElement('div');
  controls.id = 'terminal-header-controls';
  const stop = document.createElement('button');
  stop.id = 'terminal-stop-btn';
  controls.append(stop);
  document.body.append(area, controls);
}

/** The hooks every test of the panel needs; call it at the top of the file. */
export function setUpFilePanel(): void {
  beforeEach(() => {
    resetFilePanel();
    FakeEditorTabs.all.length = 0;
    viewers.length = 0;
    world.sessions.clear();
    world.fits.clear();
    for (const key of Object.keys(ipc)) Reflect.deleteProperty(ipc, key);
    for (const fn of Object.values(panelPage)) fn.mockClear();
    alertOnTarget.mockReset();
    api = panelApi();
    Object.assign(window, { api: api });
    localStorage.clear();
    // The terminal refit runs on the next frame: run it at once.
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });
    buildPage();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.body.replaceChildren();
    Reflect.deleteProperty(window, 'api');
  });
}

/** The tabs of the session `index` (the first made, by default). */
export const tabsOf = (index = 0): FakeEditorTabs => {
  const tabs = FakeEditorTabs.all.at(index);
  if (!tabs) throw new Error('the panel made no tabs');
  return tabs;
};
