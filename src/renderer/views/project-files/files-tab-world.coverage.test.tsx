// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The test world of the Files tab (files-tab-world.ts) over a scope that lacks some of the page's names: what each
// call answers without its function, and the windows. Also openPage of the golden driver, over stand-ins for the harness.
// Run: npx vitest run src/renderer/views/project-files/files-tab-world.coverage.test.tsx
import { must, invoke } from '../../../../testing/must';
import { describe, expect, test, vi } from 'vitest';
import { filesPathsCalls } from '../files-common/paths';
import { filesEnv } from './files-tab-env';
import { pointFilesEnvAt } from './files-tab-world';
import { openPage } from './files-tab.drive';
import type { Golden, View } from './files-tab.drive';
import { partly } from '../../../../testing/stand-in';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';
import { wireTerminal } from '../../app/wire/terminal';

wireProjectPage();
wireShell();
wireTerminal();

/** A member of filesEnv, or of the paths' calls, as the pointing left it: a stand-in of no declared type. */
const env = (name: string): unknown => Reflect.get(filesEnv, name);
const call = (name: string, ...args: unknown[]): unknown => invoke(filesEnv, name, ...args);
const pathsCall = (name: string, ...args: unknown[]): unknown => invoke(filesPathsCalls, name, ...args);

describe('pointFilesEnvAt', () => {
  test('a name the scope has is called, one it has not answers nothing, but every entry is managed', () => {
    const scope: Record<string, unknown> = { selectedProject: (id: string) => `P${id}`, PICONS: { icon: 1 }, folderChipLabel: (a: string) => `chip ${a}` };
    pointFilesEnvAt((name) => scope[name]);
    expect(call('selectedProject', '1')).toBe('P1');
    expect(env('PICONS')).toEqual({ icon: 1 });
    expect(env('cachedProjectTreeAll')).toBeUndefined();
    expect(call('findTreeProject', 'x')).toBeUndefined();
    expect(call('canManageBrowserEntry', '/r', 'a')).toBe(true);
    expect(pathsCall('folderChipLabel', 'a')).toBe('chip a');
    expect(pathsCall('pathBasename', '/a/b')).toBeUndefined();
  });

  test("the two windows are the scope's, or null", () => {
    pointFilesEnvAt(() => undefined);
    expect(call('projectWindow')).toBeNull();
    expect(call('sessionWindow')).toBeNull();
    const scope: Record<string, unknown> = { PROJECT_WINDOW: { project: 1 }, SESSION_WINDOW: { session: 1 }, pathBasename: () => 'base' };
    pointFilesEnvAt((name) => scope[name]);
    expect(call('projectWindow')).toEqual({ project: 1 });
    expect(call('sessionWindow')).toEqual({ session: 1 });
    expect(pathsCall('pathBasename', '/a/b')).toBe('base');
  });
});

describe('openPage', () => {
  const stubs = (hasViewer: boolean) => {
    const loaded: object[] = [];
    const document_ = document.implementation.createHTMLDocument('page');
    if (hasViewer) document_.body.innerHTML = '<div id="project-viewer"></div>';
    const pageWindow = Object.assign(window, Object.fromEntries<unknown>([]));
    const view = partly<View>({ window: pageWindow, document: document_, fake: partly<View['fake']>({ take: vi.fn(() => []) }) });
    const page = partly<View>({ fake: partly<View['fake']>({ take: vi.fn(() => []) }) });
    const golden: Golden = {
      loadLegacy: vi.fn((opts: object) => {
        loaded.push(opts);
        return Promise.resolve(view);
      }),
      renderReact: vi.fn(() => Promise.resolve(page)),
    };
    return { golden, loaded, view, page, document_ };
  };

  test('opens the page, gives it a project viewer when it has none, and installs the tab over it', async () => {
    Reflect.set(window, 'api', { platform: 'darwin', other: 1 });
    const { golden, loaded, page, document_ } = stubs(false);
    const install = vi.fn(() => Promise.resolve());
    const opened = await openPage(golden, { install, platform: 'win32', windowQuery: '?project=1', sessions: true });
    expect(loaded[0]).toMatchObject({ page: 'index', url: 'http://localhost/index.html?project=1' });
    expect(must(document_.getElementById('project-viewer')).innerHTML).toBe('<div id="ws-body"></div>');
    expect(opened.view).toBe(page);
    expect(opened.project.sessions.length).toBeGreaterThan(0);
    expect(install).toHaveBeenCalledTimes(1);
    expect(Reflect.get(window.api, 'platform')).toBe('win32');
    expect(Reflect.get(window.api, 'other')).toBe(1);
    expect(Reflect.get(window, 'projectViewer')).toBe(document_.getElementById('project-viewer'));
    Reflect.deleteProperty(window, 'api');
  });

  test("uses the viewer the page has, and a project, file system and sessions of the scenario's own", async () => {
    Reflect.set(window, 'api', {});
    const { golden, loaded, document_ } = stubs(true);
    const viewer = must(document_.getElementById('project-viewer'));
    const opened = await openPage(golden, {});
    expect(document_.getElementById('project-viewer')).toBe(viewer);
    expect(viewer.innerHTML).toBe('<div id="ws-body"></div>');
    expect(Reflect.get(window.api, 'platform')).toBe('linux');
    expect(opened.project.sessions).toEqual([]);
    expect(must(loaded.at(0))).toHaveProperty('globals.selectedProject');
    Reflect.deleteProperty(window, 'api');
  });
});
