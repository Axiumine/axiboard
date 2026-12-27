// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Preload tab (EnvTab.tsx, env-island.tsx) past what its golden pins: the editor's save, files that cannot be read,
// created or ignored, an open that is overtaken, a tab drawn over another, and a tab gone before its files arrive.
// Run: npx vitest run src/renderer/views/project-env/EnvTab.coverage.test.tsx
import { deferred, queryOf } from '../../../../testing/test-dom';
import { must } from '../../../../testing/must';
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';

type Options = { onSave(filePath: string, content: string, options: unknown): Promise<{ ok: boolean; code?: string; error?: string; version?: string }> };
const h = vi.hoisted(() => ({
  panels: [] as { host: HTMLElement; filePath: string | null; options: Options; open: Mock<(title: string, filePath: string) => void>; leave: boolean }[],
  filesRoots: vi.fn<(project: unknown) => unknown>(),
  findTreeProject: vi.fn<(id: string) => unknown>(),
  selectedProject: vi.fn<() => unknown>(),
  shortPathLabel: vi.fn<(path: string) => string | undefined>(),
  bindFilesDivider: vi.fn<(project: unknown, container: unknown) => void>(),
  readSourcesAgain: vi.fn<(projectId: string, names: readonly string[]) => Promise<void>>(),
}));
vi.mock('./StaleSessions', () => ({ StaleSessions: () => null }));
vi.mock('../overview/use-sources', () => ({ readSourcesAgain: h.readSourcesAgain }));

vi.mock('../../ui/icons', () => ({ PICONS: new Proxy({}, { get: (_t, name) => (size: number) => `<i class="${String(name)}-${size}"></i>` }) }));
vi.mock('../viewer/viewer-panel', () => ({
  ViewerPanel: class {
    filePath: string | null = null;
    leave = true;
    open = vi.fn((_title: string, filePath: string) => {
      this.filePath = filePath;
    });
    host: HTMLElement;
    options: Options;
    constructor(host: HTMLElement, options: Options) {
      this.host = host;
      this.options = options;
      h.panels.push(this);
    }
    confirmLeave() {
      return Promise.resolve(this.leave);
    }
  },
}));
vi.mock('../files-common/paths', () => ({ filesRoots: h.filesRoots }));
vi.mock('../project-files/files-tab', () => ({ bindFilesDivider: h.bindFilesDivider }));
vi.mock('../project-page/settings', () => ({ shortPathLabel: h.shortPathLabel }));
vi.mock('../projects/helpers-island', () => ({
  projectHelpers: () => ({ findTreeProject: h.findTreeProject, selectedProject: h.selectedProject }),
}));

import { EnvTab, Row, envEntries, resetEnvTabs } from './EnvTab';
import { installEnvTab, renderEnvTab } from './env-island';
import { wantEnvFolder } from './wanted-folder';

const PROJECT = { id: 'p1', name: 'Demo', root: '/p', folders: [] };
const ROOTS = [
  { path: '/p', label: 'Project', kind: 'project' },
  { path: '/f', label: 'Libs', kind: 'folder' },
];
const FILES = {
  ok: true,
  entries: [
    { path: '/p', exists: true, filePath: '/p/local.sh', gitIgnored: true },
    { path: '/f', exists: true, filePath: '/f/local.sh', gitIgnored: false },
  ],
};
const api = { saveFileForPanel: vi.fn(), projectEnvFiles: vi.fn(), createProjectEnvFile: vi.fn(), excludeProjectEnvFile: vi.fn(), readProjectFile: vi.fn() };

const flush = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const newBody = (): HTMLElement => {
  const body = document.createElement('div');
  document.body.append(body);
  return body;
};
const open = async (project = PROJECT, body = newBody()): Promise<HTMLElement> => {
  act(() => {
    renderEnvTab(project, body);
  });
  await flush();
  return body;
};
const error = (body: HTMLElement): string => must(body.querySelector('#ws-env-error')).textContent;
const editor = (): Options => must(h.panels.at(-1)).options;

beforeEach(() => {
  document.body.replaceChildren();
  vi.clearAllMocks();
  h.panels.length = 0;
  resetEnvTabs();
  h.filesRoots.mockReturnValue(ROOTS);
  h.findTreeProject.mockReturnValue(PROJECT);
  h.selectedProject.mockReturnValue(PROJECT);
  h.shortPathLabel.mockImplementation((p: string) => p);
  api.projectEnvFiles.mockResolvedValue(FILES);
  api.readProjectFile.mockImplementation((dir: string) => Promise.resolve({ ok: true, content: `# ${dir}`, filePath: `${dir}/local.sh` }));
  api.saveFileForPanel.mockResolvedValue({ ok: true });
  api.createProjectEnvFile.mockResolvedValue({ ok: true });
  api.excludeProjectEnvFile.mockResolvedValue({ ok: true });
  Object.assign(window, { api: api });
});

afterEach(() => {
  Reflect.deleteProperty(window, 'api');
});

describe('the editor', () => {
  test('a save is answered ok, or fails with the reason shown in the tab', async () => {
    const body = await open();
    expect(h.panels).toHaveLength(1);
    expect(must(h.panels.at(0)).open).toHaveBeenCalledWith('Demo · local.sh', '/p/local.sh', '# /p', expect.anything());
    expect(await editor().onSave('/p/local.sh', 'a', {})).toEqual({ ok: true });
    api.saveFileForPanel.mockResolvedValueOnce(null);
    expect(await editor().onSave('/p/local.sh', 'a', {})).toEqual({ ok: false });
    await flush();
    expect(error(body)).toBe('Could not save the file.');
    api.saveFileForPanel.mockResolvedValueOnce({ error: 'Disk full' });
    await editor().onSave('/p/local.sh', 'a', {});
    await flush();
    expect(error(body)).toBe('Disk full');
    api.saveFileForPanel.mockResolvedValueOnce({ ok: false });
    expect(await editor().onSave('/p/local.sh', 'a', {})).toEqual({ ok: false });
  });

  test('the version of the file that was read opens the panel; a file that changed on disk is told to the panel, which asks, with no error shown; the version written goes back', async () => {
    api.readProjectFile.mockImplementation((dir: string) => Promise.resolve({ ok: true, content: `# ${dir}`, filePath: `${dir}/local.sh`, version: 'v1' }));
    const body = await open();
    expect(must(h.panels.at(0)).open).toHaveBeenCalledWith('Demo · local.sh', '/p/local.sh', '# /p', expect.objectContaining({ version: 'v1' }));
    api.saveFileForPanel.mockResolvedValueOnce({ ok: false, code: 'CHANGED', error: 'The file changed on the computer', version: 'v2' });
    expect(await editor().onSave('/p/local.sh', 'a', { expectedVersion: 'v1' })).toEqual({ ok: false, code: 'CHANGED', error: 'The file changed on the computer' });
    expect(api.saveFileForPanel).toHaveBeenLastCalledWith('/p/local.sh', 'a', { expectedVersion: 'v1' });
    await flush();
    expect(error(body)).toBe('');
    api.saveFileForPanel.mockResolvedValueOnce({ ok: true, version: 'v3' });
    expect(await editor().onSave('/p/local.sh', 'a', { expectedVersion: 'v1' })).toEqual({ ok: true, version: 'v3' });
  });

  test('a save with no file ever opened, or for a project the page lost, shows nothing', async () => {
    api.readProjectFile.mockResolvedValue({ ok: false, error: 'No such file' });
    const body = await open();
    expect(must(body.querySelector('.ws-editor-empty')).textContent).toBe('No such file');
    api.saveFileForPanel.mockResolvedValue(null);
    expect(await editor().onSave('/p/local.sh', 'a', {})).toEqual({ ok: false });
    expect(h.findTreeProject).not.toHaveBeenCalled();
    api.readProjectFile.mockResolvedValue({ ok: true, content: 'x', filePath: '/p/local.sh' });
    resetEnvTabs();
    h.panels.length = 0;
    const second = await open();
    h.findTreeProject.mockReturnValue(null);
    await editor().onSave('/p/local.sh', 'a', {});
    await flush();
    expect(error(second)).toBe('');
  });
});

describe('the files', () => {
  test('a refusal without a reason, a thrown error and a reply with no list all end in a message', async () => {
    // The tab starts its effect twice (StrictMode): the answer is the same for both.
    api.projectEnvFiles.mockResolvedValue(null);
    expect(error(await open())).toBe('Could not read the preload files.');
    resetEnvTabs();
    api.projectEnvFiles.mockRejectedValue(new Error('main is busy'));
    expect(error(await open())).toBe('main is busy');
    resetEnvTabs();
    api.projectEnvFiles.mockResolvedValue({ ok: true });
    const body = await open();
    expect(error(body)).toBe('');
    expect(must(body.querySelector('.ws-env-empty')).textContent).toBe('Loading…');
  });

  test('a page that gives no folders lists none', () => {
    h.filesRoots.mockReturnValueOnce(undefined);
    expect(envEntries(PROJECT, { entries: FILES.entries })).toEqual([]);
  });

  test('a row without actions, and a path with no short label, still draws and its buttons do nothing', () => {
    h.shortPathLabel.mockReturnValue(undefined);
    const entry = { path: '/f', label: 'Libs', kind: 'folder', exists: false };
    const { container, rerender } = render(<Row entry={entry} selected={false} />);
    expect(must(container.querySelector('.ws-env-create')).getAttribute('title')).toBe('Create local.sh in /f');
    fireEvent.click(must(container.querySelector('.ws-env-create')));
    rerender(<Row entry={{ ...entry, exists: true, filePath: '/f/local.sh', gitIgnored: false }} selected />);
    fireEvent.click(must(container.querySelector('.ws-env-open')));
    fireEvent.click(must(container.querySelector('.ws-env-exclude')));
    expect(must(container.querySelector('.ws-env-row')).className).toContain('selected');
  });
});

describe('opening a file', () => {
  const rowButton = (body: HTMLElement, path: string): HTMLButtonElement => queryOf(body, `.ws-env-open[data-path="${path}"]`, HTMLButtonElement);

  test('another folder asks before leaving an open file, and the same one is put back as it was', async () => {
    const body = await open();
    const panel = must(h.panels.at(0));
    panel.leave = false;
    api.readProjectFile.mockClear();
    fireEvent.click(rowButton(body, '/f'));
    await flush();
    expect(api.readProjectFile).not.toHaveBeenCalled();
    panel.leave = true;
    fireEvent.click(rowButton(body, '/f'));
    await flush();
    expect(panel.open).toHaveBeenLastCalledWith('Demo · Libs · local.sh', '/f/local.sh', '# /f', expect.anything());
    api.readProjectFile.mockClear();
    fireEvent.click(rowButton(body, '/f'));
    await flush();
    expect(api.readProjectFile).not.toHaveBeenCalled();
    expect(must(body.querySelector('.ws-editor')).firstElementChild).toBe(panel.host);
  });

  test('a read that fails, with or without a reason, leaves a note instead of the editor', async () => {
    const body = await open();
    api.readProjectFile.mockResolvedValueOnce({ ok: false });
    fireEvent.click(rowButton(body, '/f'));
    await flush();

    expect(must(body.querySelector('.ws-editor-empty')).textContent).toBe('Could not open the file.');
    api.readProjectFile.mockRejectedValueOnce(new Error('<gone>'));
    fireEvent.click(rowButton(body, '/f'));
    await flush();
    expect(must(body.querySelector('.ws-editor-empty')).textContent).toBe('<gone>');
  });

  test('an answer that arrives after the page moved on is dropped', async () => {
    const body = await open();
    const opened = must(h.panels.at(0)).open.mock.calls.length;
    h.selectedProject.mockReturnValue({ id: 'other' });
    fireEvent.click(rowButton(body, '/f'));
    await flush();
    expect(api.readProjectFile).toHaveBeenLastCalledWith('/f', 'local.sh');
    expect(body.querySelector('.ws-editor-empty')).toBeNull();
    expect(must(h.panels.at(0)).open).toHaveBeenCalledTimes(opened);
  });

  test('a file the main process names with no text falls back to the listed path and an empty body', async () => {
    api.readProjectFile.mockResolvedValue({ ok: true });
    await open();
    expect(must(h.panels.at(0)).open).toHaveBeenCalledWith('Demo · local.sh', '/p/local.sh', '', expect.anything());
  });

  test('a row the page no longer lists opens nothing', async () => {
    const body = await open();
    const opened = must(h.panels.at(0)).open.mock.calls.length;
    api.readProjectFile.mockClear();
    h.filesRoots.mockReturnValue([ROOTS[0]]);
    fireEvent.click(rowButton(body, '/f'));
    await flush();
    expect(api.readProjectFile).not.toHaveBeenCalled();
    expect(must(h.panels.at(0)).open).toHaveBeenCalledTimes(opened);
  });

  test('a folder without a file cannot be opened', async () => {
    api.projectEnvFiles.mockResolvedValue({
      ok: true,
      entries: [
        { path: '/p', exists: false },
        { path: '/f', exists: false },
      ],
    });
    const body = await open();
    expect(h.panels).toHaveLength(0);
    expect(must(body.querySelector('.ws-env-order')).hasAttribute('hidden')).toBe(true);
  });
});

describe('creating and ignoring', () => {
  const MISSING = {
    ok: true,
    entries: [
      { path: '/p', exists: true, filePath: '/p/local.sh', gitIgnored: false },
      { path: '/f', exists: false },
    ],
  };
  /** A reload of the files that waits, so the message of the failed action can be read before the reload clears it. */
  const hold = (): (() => void) => {
    const pending = deferred<unknown>();
    api.projectEnvFiles.mockReturnValueOnce(pending.promise);
    return () => pending.resolve(MISSING);
  };

  test('a file that cannot be created or ignored says why, with or without a reason', async () => {
    api.projectEnvFiles.mockResolvedValue(MISSING);
    const body = await open();
    for (const [answer, message] of [
      [null, 'Could not create the file.'],
      [{ ok: false, error: 'Read-only' }, 'Read-only'],
    ] as const) {
      api.createProjectEnvFile.mockResolvedValueOnce(answer);
      const release = hold();
      fireEvent.click(must(body.querySelector('.ws-env-create')));
      await flush();
      expect(error(body)).toBe(message);
      release();
      await flush();
      expect(error(body)).toBe('');
    }
    api.excludeProjectEnvFile.mockResolvedValueOnce(null);
    const release = hold();
    fireEvent.click(must(body.querySelector('.ws-env-exclude')));
    await flush();
    expect(error(body)).toBe('Could not change .git/info/exclude.');
    release();
    await flush();
  });

  test('a created file opens, and an ignore that succeeds leaves no error', async () => {
    api.projectEnvFiles.mockResolvedValue(MISSING);
    const body = await open();
    api.projectEnvFiles.mockResolvedValue(FILES);
    fireEvent.click(must(body.querySelector('.ws-env-create')));
    await flush();
    expect(must(h.panels.at(0)).open).toHaveBeenLastCalledWith('Demo · Libs · local.sh', '/f/local.sh', '# /f', expect.anything());
    fireEvent.click(must(body.querySelector('.ws-env-exclude')));
    await flush();
    expect(api.excludeProjectEnvFile).toHaveBeenCalledWith('p1', '/f');
    expect(error(body)).toBe('');
  });

  test('a tab that went while main answered a create is not drawn nor opened', async () => {
    api.projectEnvFiles.mockResolvedValue(MISSING);
    const body = await open();
    api.createProjectEnvFile.mockImplementationOnce(() => {
      body.remove();
      return Promise.resolve({ ok: true });
    });
    api.readProjectFile.mockClear();
    fireEvent.click(must(body.querySelector('.ws-env-create')));
    await flush();
    expect(api.createProjectEnvFile).toHaveBeenCalledTimes(1);
    expect(api.readProjectFile).not.toHaveBeenCalled();
  });

  test('an ignore that finishes after the tab went does not redraw it', async () => {
    api.projectEnvFiles.mockResolvedValue(MISSING);
    const body = await open();
    api.excludeProjectEnvFile.mockImplementationOnce(() => {
      body.remove();
      return Promise.resolve({ ok: true });
    });
    fireEvent.click(must(body.querySelector('.ws-env-exclude')));
    await flush();
    expect(api.excludeProjectEnvFile).toHaveBeenCalledTimes(1);
  });
});

describe('drawing over and tearing down', () => {
  test('drawing a tab again unmounts the old one, even when its DOM was replaced', async () => {
    const body = await open();
    act(() => {
      renderEnvTab(PROJECT, body);
    });
    await flush();
    expect(body.querySelectorAll('.ws-env-row')).toHaveLength(2);
    // React reports the failed unmount of replaced DOM as an uncaught error: the page's window gets it, the draw goes on.
    const swallow = (event: ErrorEvent): void => {
      event.preventDefault();
    };
    window.addEventListener('error', swallow);
    try {
      body.replaceChildren(document.createElement('p'));
      renderEnvTab(PROJECT, body);
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      window.removeEventListener('error', swallow);
    }
    expect(body.querySelectorAll('.ws-env-row')).toHaveLength(2);
    expect(h.bindFilesDivider).toHaveBeenCalled();
  });

  test('the repaint hook of a tab that is not the latest is left to the latest', async () => {
    const first = render(<EnvTab project={PROJECT} body={newBody()} />);
    const second = render(<EnvTab project={{ ...PROJECT, id: 'p2' }} body={newBody()} />);
    first.unmount();
    await flush();
    expect(second.container.querySelectorAll('.ws-env-row')).toHaveLength(2);
    second.unmount();
  });

  test('a tab unmounted while its files load draws no list and opens nothing', async () => {
    const pending = deferred<unknown>();
    api.projectEnvFiles.mockReturnValue(pending.promise);
    const body = newBody();
    act(() => {
      renderEnvTab(PROJECT, body);
    });
    const { unmountIsland } = await import('../../app/mount');
    unmountIsland(body, { sync: true });
    pending.resolve(FILES);
    await flush();
    expect(h.panels).toHaveLength(0);
  });

  test('a tab removed from the page while its files load is not drawn', async () => {
    const pending = deferred<unknown>();
    api.projectEnvFiles.mockReturnValue(pending.promise);
    const body = newBody();
    act(() => {
      renderEnvTab(PROJECT, body);
    });
    body.remove();
    pending.resolve(FILES);
    await flush();
    expect(h.panels).toHaveLength(0);
  });

  test('the page entry has nothing to start', () => {
    expect(() => installEnvTab()).not.toThrow();
  });
});

describe('who shows what a local.sh changes, the list above and the Overview, reads it again', () => {
  test('after a save; a refused one, and one for no project, change nothing', async () => {
    api.readProjectFile.mockResolvedValue({ ok: false, error: 'No such file' });
    await open();
    await act(async () => {
      await editor().onSave('/p/local.sh', 'A=1', {});
    });
    expect(h.readSourcesAgain).not.toHaveBeenCalled();
    resetEnvTabs();
    api.readProjectFile.mockResolvedValue({ ok: true, content: 'x', filePath: '/p/local.sh' });
    await open();
    api.saveFileForPanel.mockResolvedValueOnce({ ok: false, error: 'changed' });
    await act(async () => {
      await editor().onSave('/p/local.sh', 'A=1', {});
    });
    expect(h.readSourcesAgain).not.toHaveBeenCalled();
    await act(async () => {
      await editor().onSave('/p/local.sh', 'A=1', {});
    });
    expect(h.readSourcesAgain.mock.calls).toEqual([['p1', ['restart', 'env']]]);
  });

  test('after a file is made, and after one is ignored', async () => {
    api.projectEnvFiles.mockResolvedValue({
      ok: true,
      entries: [
        { path: '/p', exists: true, filePath: '/p/local.sh', gitIgnored: false },
        { path: '/f', exists: false },
      ],
    });
    const body = await open();
    for (const button of ['.ws-env-create', '.ws-env-exclude']) {
      h.readSourcesAgain.mockClear();
      fireEvent.click(must(body.querySelector(button)));
      await flush();
      expect(h.readSourcesAgain.mock.calls).toEqual([['p1', ['restart', 'env']]]);
    }
  });
});

describe('a folder that another part of the page asked for', () => {
  const picked = (body: HTMLElement): string | null | undefined => body.querySelector('.ws-env-row.selected')?.getAttribute('data-path');

  test('is the one the tab opens on, once', async () => {
    wantEnvFolder('p1', '/f');
    const body = await open();
    expect(picked(body)).toBe('/f');
    expect(api.readProjectFile).toHaveBeenLastCalledWith('/f', 'local.sh');
    resetEnvTabs();
    expect(picked(await open())).toBe('/p');
  });

  test('gives way to the text the user keeps, and to a folder that has a file', async () => {
    await open();
    must(h.panels.at(-1)).leave = false;
    wantEnvFolder('p1', '/f');
    expect(picked(await open())).toBe('/p');
    wantEnvFolder('p1', '/gone');
    expect(picked(await open())).toBe('/p');
  });
});
