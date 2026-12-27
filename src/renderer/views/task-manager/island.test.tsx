// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager's islands: the viewer of the main window with its open and close, and the window of its own.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, resetTaskManagerPage, sessionOwner, usage } from './controller.scenarios';

vi.mock('./legacy', async () => {
  const scenarios = await import('./controller.scenarios');
  return { ...scenarios.legacyModule, appGlobals: () => ({ ...scenarios.page.globals, sessionMap: new Map<string, never>(), pendingSessions: new Map<string, never>() }) };
});
vi.mock('../../ui/overlay-target', async () => (await import('./controller.scenarios')).overlayModule);
const revealed = vi.hoisted(() => ({ names: [] as string[] }));
vi.mock('../sidebar/reveal', () => ({
  withReveal: (name: string, fn: () => void) => () => {
    revealed.names.push(name);
    fn();
  },
}));

/** A fresh copy of the module: the viewer it keeps is state of the module. */
let island: typeof import('./island');

beforeEach(async () => {
  resetTaskManagerPage();
  revealed.names.length = 0;
  vi.resetModules();
  island = await import('./island');
  document.body.insertAdjacentHTML('beforeend', '<div id="process-viewer-body"></div><span id="process-viewer-status"></span><button id="process-viewer-refresh"></button>');
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the main window', () => {
  test('there is no viewer before the page is set up, and none on a page without its body', () => {
    expect(island.processViewerMain()).toBeNull();
    document.getElementById('process-viewer-body')?.remove();
    island.installProcessViewerIsland();
    expect(island.processViewerMain()).toBeNull();
  });

  test("the viewer opens with the sidebar's reveal, draws the measurement and closes", async () => {
    api.getProcessUsage.mockResolvedValue(usage([sessionOwner('a', { found: true })]));
    island.installProcessViewerIsland();
    const viewer = island.processViewerMain();
    expect(viewer).not.toBeNull();
    viewer?.open();
    expect(revealed.names).toEqual(['openProcessViewer']);
    expect(document.getElementById('process-viewer')?.style.display).toBe('flex');
    await vi.waitFor(() => {
      expect(document.querySelector('.pm-owner')).not.toBeNull();
    });
    viewer?.close();
    expect(document.getElementById('process-viewer')?.style.display).toBe('none');
  });
});

describe('the window of its own', () => {
  test('it draws and measures at once', async () => {
    island.installTaskManagerWindow();
    await vi.waitFor(() => {
      expect(api.getProcessUsage).toHaveBeenCalled();
    });
    expect(document.querySelector('.pm-wrap')).not.toBeNull();
  });

  test('a page without the body has nothing to install', () => {
    document.getElementById('process-viewer-body')?.remove();
    island.installTaskManagerWindow();
    expect(api.getProcessUsage).not.toHaveBeenCalled();
  });
});
