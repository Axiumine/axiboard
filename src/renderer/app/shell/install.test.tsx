// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Installing the app shell (install.ts): the boot that runs once, on the first DOMContentLoaded, each part of the shell in its
// order, and the containers rendered at the end of <body> when the page does not have them. The parts are stand-ins.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  order: [] as string[],
  failing: { part: '' },
  mountIsland: vi.fn<(host: HTMLElement, node: unknown, options: unknown) => void>(),
  followHandoffs: vi.fn<(redraw: () => void) => void>(),
  refreshSidebar: vi.fn(),
  offerContinuationWith: vi.fn<(open: unknown) => void>(),
  showContinueDialog: vi.fn(),
}));
const part = (name: string) => () => {
  mocks.order.push(name);
  if (mocks.failing.part === name) throw new Error(`${name} failed`);
};

vi.mock('../mount', () => ({ mountIsland: mocks.mountIsland }));
vi.mock('./Containers', () => ({ AppContainers: () => null }));
vi.mock('./core', () => ({ startCore: part('core') }));
vi.mock('./activity', () => ({ startActivity: part('activity') }));
vi.mock('./ipc', () => ({ startIpc: part('ipc') }));
vi.mock('./sidebar-controls', () => ({ startSidebarControls: part('sidebar-controls'), refreshSidebar: mocks.refreshSidebar }));
vi.mock('../../state/handoffs', () => ({ followHandoffs: mocks.followHandoffs }));
vi.mock('./limit-offer', () => ({ offerContinuationWith: mocks.offerContinuationWith }));
vi.mock('../../views/dialogs/dialogs', () => ({ showContinueDialog: mocks.showContinueDialog }));
vi.mock('./running', () => ({ startRunning: part('running') }));
vi.mock('./projects', () => ({ startProjects: part('projects') }));
vi.mock('./open-session', () => ({ startOpenSession: part('open-session') }));
vi.mock('./tabs', () => ({ startTabs: part('tabs') }));
vi.mock('./init', () => ({ startInit: part('init') }));
vi.mock('./status-bar', () => ({ startStatusBar: part('status-bar') }));
vi.mock('../../ui/utils', () => ({ followMenuClis: part('menu-clis') }));
vi.mock('../../state/other-clis', () => ({ followOtherClis: part('other-clis') }));

beforeEach(() => {
  delete window.__ax;
  vi.resetModules();
  mocks.order.length = 0;
  mocks.failing.part = '';
  mocks.mountIsland.mockClear();
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the boot of the shell', () => {
  test('it starts each part in its order, once, and gives the values of the state their first values', async () => {
    const { bootAppShell } = await import('./install');
    const state = await import('./state');
    expect(window.__ax?.state.values.size ?? 0).toBe(0);
    bootAppShell();
    expect(mocks.order).toEqual(['core', 'activity', 'ipc', 'sidebar-controls', 'running', 'projects', 'open-session', 'tabs', 'init', 'status-bar', 'menu-clis', 'other-clis']);
    expect(window.__ax?.state.values.size).toBe(Object.keys(state.app).length);
    bootAppShell();
    expect(mocks.order).toHaveLength(12);
    expect(mocks.offerContinuationWith).toHaveBeenLastCalledWith(mocks.showContinueDialog);
  });

  test('a part that throws is reported by its name, and the parts after it start all the same', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.failing.part = 'ipc';
    const { bootAppShell } = await import('./install');
    expect(() => bootAppShell()).not.toThrow();
    expect(mocks.order).toHaveLength(12);
    expect(mocks.order.at(-1)).toBe('other-clis');
    expect(consoleError).toHaveBeenCalledWith('[page] step (ipc)', expect.objectContaining({ message: 'ipc failed' }));
    consoleError.mockRestore();
  });

  test('it waits for the first DOMContentLoaded of the page and boots once', async () => {
    const { installAppShell } = await import('./install');
    installAppShell();
    expect(mocks.order).toEqual([]);
    window.dispatchEvent(new Event('DOMContentLoaded'));
    expect(mocks.order).toHaveLength(12);
    window.dispatchEvent(new Event('DOMContentLoaded'));
    expect(mocks.order).toHaveLength(12);
  });
});

describe('the sessions that continue another one', () => {
  test('they are read at boot, and the list is drawn again only when it has projects', async () => {
    const { bootAppShell } = await import('./install');
    const { app } = await import('./state');
    bootAppShell();
    const redraw = mocks.followHandoffs.mock.lastCall?.[0];
    app.cachedAllProjects = [];
    redraw?.();
    expect(mocks.refreshSidebar).not.toHaveBeenCalled();
    app.cachedAllProjects = [{ folder: 'f', projectPath: '/p', sessions: [] }];
    redraw?.();
    expect(mocks.refreshSidebar).toHaveBeenCalledTimes(1);
    app.cachedAllProjects = [];
  });
});

describe('the containers of the page', () => {
  test('they are rendered into the body when the page does not have them, and kept when it does', async () => {
    const { installAppContainers } = await import('./install');
    installAppContainers();
    expect(mocks.mountIsland).toHaveBeenCalledTimes(1);
    const [host, , options] = mocks.mountIsland.mock.calls.at(0) ?? [];
    expect(host).toBeInstanceOf(HTMLDivElement);
    expect(options).toEqual({ sync: true });
    document.body.innerHTML = '<div id="app-container"></div>';
    installAppContainers();
    expect(mocks.mountIsland).toHaveBeenCalledTimes(1);
  });
});
