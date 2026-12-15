// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The test world of the Files tab (files-tab-world.ts) over a scope that lacks some of the page's names: what each
// call answers without its function, and the windows. Also openPage of the golden driver, over stand-ins for the harness.
// Run: npx vitest run src/renderer/views/project-files/files-tab-world.coverage.test.tsx
import { must } from '../../../../testing/must';
import { describe, expect, test, vi } from 'vitest';
import { filesPathsCalls } from '../files-common/paths';
import { filesEnv } from './files-tab';
import { pointFilesEnvAt } from './files-tab-world';
import { openPage } from './files-tab.drive';
import type { Golden, View } from './files-tab.drive';

const env = filesEnv as unknown as Record<string, (...args: unknown[]) => unknown> & Record<string, unknown>;

describe('pointFilesEnvAt', () => {
  test('a name the scope has is called, one it has not answers nothing, but every entry is managed', () => {
    const scope: Record<string, unknown> = { selectedProject: (id: string) => `P${id}`, PICONS: { icon: 1 }, folderChipLabel: (a: string) => `chip ${a}` };
    pointFilesEnvAt(name => scope[name]);
    expect(must(env.selectedProject)('1')).toBe('P1');
    expect(env.PICONS).toEqual({ icon: 1 });
    expect(env.cachedProjectTreeAll).toBeUndefined();
    expect(must(env.findTreeProject)('x')).toBeUndefined();
    expect(must(env.canManageBrowserEntry)('/r', 'a')).toBe(true);
    expect(must((filesPathsCalls as unknown as Record<string, (...a: unknown[]) => unknown>).folderChipLabel)('a')).toBe('chip a');
    expect(must((filesPathsCalls as unknown as Record<string, (...a: unknown[]) => unknown>).pathBasename)('/a/b')).toBeUndefined();
  });

  test('the two windows are the scope\'s, or null', () => {
    pointFilesEnvAt(() => undefined);
    expect(must(env.projectWindow)()).toBeNull();
    expect(must(env.sessionWindow)()).toBeNull();
    const scope: Record<string, unknown> = { PROJECT_WINDOW: { project: 1 }, SESSION_WINDOW: { session: 1 }, pathBasename: () => 'base' };
    pointFilesEnvAt(name => scope[name]);
    expect(must(env.projectWindow)()).toEqual({ project: 1 });
    expect(must(env.sessionWindow)()).toEqual({ session: 1 });
    expect(must((filesPathsCalls as unknown as Record<string, (...a: unknown[]) => unknown>).pathBasename)('/a/b')).toBe('base');
  });
});

describe('openPage', () => {
  const stubs = (hasViewer: boolean) => {
    const loaded: Record<string, unknown>[] = [];
    const document_ = document.implementation.createHTMLDocument('page');
    if (hasViewer) document_.body.innerHTML = '<div id="project-viewer"></div>';
    const view = { window, document: document_, fake: { take: vi.fn(() => []) } } as unknown as View;
    const page = { fake: { take: vi.fn(() => []) } } as unknown as View;
    const golden: Golden = {
      loadLegacy: vi.fn((opts: object) => { loaded.push(opts as Record<string, unknown>); return Promise.resolve(view); }),
      renderReact: vi.fn(() => Promise.resolve(page)),
    };
    return { golden, loaded, view, page, document_ };
  };

  test('opens the page, gives it a project viewer when it has none, and installs the tab over it', async () => {
    (window as unknown as { api: unknown }).api = { platform: 'darwin', other: 1 };
    const { golden, loaded, page, document_ } = stubs(false);
    const install = vi.fn(() => Promise.resolve());
    const opened = await openPage(golden, { install, platform: 'win32', windowQuery: '?project=1', sessions: true });
    expect(loaded[0]).toMatchObject({ page: 'index', url: 'http://localhost/index.html?project=1' });
    expect(must(document_.getElementById('project-viewer')).innerHTML).toBe('<div id="ws-body"></div>');
    expect(opened.view).toBe(page);
    expect(opened.project.sessions.length).toBeGreaterThan(0);
    expect(install).toHaveBeenCalledTimes(1);
    const api = window.api as unknown as Record<string, unknown>;
    expect(api.platform).toBe('win32');
    expect(api.other).toBe(1);
    expect((window as unknown as { projectViewer: Element }).projectViewer).toBe(document_.getElementById('project-viewer'));
    delete (window as unknown as { api?: unknown }).api;
  });

  test('uses the viewer the page has, and a project, file system and sessions of the scenario\'s own', async () => {
    (window as unknown as { api: unknown }).api = {};
    const { golden, loaded, document_ } = stubs(true);
    const viewer = must(document_.getElementById('project-viewer'));
    const opened = await openPage(golden, {});
    expect(document_.getElementById('project-viewer')).toBe(viewer);
    expect(viewer.innerHTML).toBe('<div id="ws-body"></div>');
    expect((window.api as unknown as Record<string, unknown>).platform).toBe('linux');
    expect(opened.project.sessions).toEqual([]);
    expect(must(loaded.at(0)).globals).toHaveProperty('selectedProject');
    delete (window as unknown as { api?: unknown }).api;
  });
});
