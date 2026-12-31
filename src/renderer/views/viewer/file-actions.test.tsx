// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The file actions the Files tab and the session file browser share (file-actions.ts): how an action's change moves
// a path, the fallback to the default application, and the context menu of a row with what each item does.
import { beforeEach, describe, expect, test, vi } from 'vitest';

const ui = vi.hoisted(() => ({ alerts: [] as string[], menus: [] as unknown[][], positions: [] as object[], prompt: null as string | null }));

vi.mock('../../ui/overlay-target', () => ({
  alertOnTarget: (message: string) => {
    ui.alerts.push(message);
  },
}));
vi.mock('../../ui/context-menu', () => ({
  showContextMenu: (items: unknown[], position: object) => {
    ui.menus.push(items);
    ui.positions.push(position);
  },
}));
vi.mock('../checks/who-changed', async (original) => ({ ...(await original<typeof import('../checks/who-changed')>()), openWhoChanged: vi.fn() }));
vi.mock('../../ui/prompt-dialog', () => ({ showPromptDialog: () => Promise.resolve(ui.prompt) }));

import { openWhoChanged } from '../checks/who-changed';
import { must, nth } from '../../../../testing/test-dom';
import { bindFileEntryMenu, fileEntryMenuItems, openUnsupportedFile, projectEntryPath, remapFileActionPath, remapFileActionRelative } from './file-actions';
import type { FileActionChange, FileEntry, FileMenuItem } from './file-actions';
import { clearViewerHooks } from './editor-tabs.scenarios';
import { setViewerPageHooks } from './page-hooks';
import { callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

const api = {
  platform: 'linux',
  openFileExternally: vi.fn(),
  manageProjectEntry: vi.fn(),
  writeClipboard: vi.fn(),
};

beforeEach(() => {
  ui.alerts.length = 0;
  ui.menus.length = 0;
  ui.positions.length = 0;
  ui.prompt = null;
  api.platform = 'linux';
  for (const fn of [api.openFileExternally, api.manageProjectEntry, api.writeClipboard]) fn.mockReset();
  Object.defineProperty(window, 'api', { configurable: true, value: api });
  clearViewerHooks('applyProjectFileAction', 'applyBrowserFileAction', 'canManageBrowserEntry', 'projectTreeReveal', 'gitChangesConfirm', 'flushViewerDrafts');
});

describe('projectEntryPath', () => {
  test('joins a root and a relative path with the platform separator, and drops the root trailing one', () => {
    expect(projectEntryPath('/repo/', 'src/a.ts')).toBe('/repo/src/a.ts');
    expect(projectEntryPath('/repo')).toBe('/repo');
    api.platform = 'win32';
    expect(projectEntryPath('C:\\repo\\', 'src\\a.ts')).toBe('C:\\repo\\src\\a.ts');
  });
});

/** What main's manageProjectEntry answers for `relativePath` of `projectPath`, moved to `to` (none: the Trash). */
function change(projectPath: string, relativePath: string, to?: string, extra: object = {}): FileActionChange {
  const sep = projectPath.includes('\\') ? '\\' : '/';
  return {
    projectPath,
    relativePath,
    filePath: projectPath + sep + relativePath,
    ...(to ? { newRelativePath: to, newFilePath: projectPath + sep + to } : {}),
    ...extra,
  };
}

describe('remapFileActionPath', () => {
  const move = change('/repo', 'src', 'lib');

  test('leaves a path that is empty or that no change touches', () => {
    expect(remapFileActionPath('', move)).toBe('');
    expect(remapFileActionPath(null, move)).toBeNull();
    expect(remapFileActionPath('/repo/other/a.ts', move)).toBe('/repo/other/a.ts');
    expect(remapFileActionPath('/repo/srcs/a.ts', move)).toBe('/repo/srcs/a.ts');
  });

  test('follows a rename of the path or of a folder above it, into another root too', () => {
    expect(remapFileActionPath('/repo/src', move)).toBe('/repo/lib');
    expect(remapFileActionPath('/repo/src/a.ts', move)).toBe('/repo/lib/a.ts');
    expect(remapFileActionPath('/repo/src/a.ts', change('/repo', 'src', 'lib', { newProjectPath: '/other' }))).toBe('/other/lib/a.ts');
    const byFile = { projectPath: '/elsewhere', relativePath: 'x', filePath: '/repo/src/a.ts', newFilePath: '/repo/src/b.ts' };
    expect(remapFileActionPath('/repo/src/a.ts', byFile)).toBe('/repo/src/b.ts');
  });

  test('says null for a path that went to the Trash, and asks each of several changes in turn', () => {
    expect(remapFileActionPath('/repo/src/a.ts', change('/repo', 'src'))).toBeNull();
    const several = { changes: [move, change('/repo', 'x.ts', 'y.ts')] };
    expect(remapFileActionPath('/repo/x.ts', several)).toBe('/repo/y.ts');
    expect(remapFileActionPath('/repo/z.ts', several)).toBe('/repo/z.ts');
  });

  test('compares Windows paths without case or the kind of slash', () => {
    api.platform = 'win32';
    expect(remapFileActionPath('C:\\Repo\\SRC\\a.ts', change('C:\\repo', 'src', 'lib'))).toBe('C:\\repo\\lib\\a.ts');
    expect(remapFileActionPath('c:/repo/other.ts', change('C:\\repo', 'src', 'lib'))).toBe('c:/repo/other.ts');
  });
});

describe('remapFileActionRelative', () => {
  const move = change('/repo', 'src', 'lib');

  test('keeps a path that is empty or untouched', () => {
    expect(remapFileActionRelative('/repo', '', move)).toBe('');
    expect(remapFileActionRelative('/repo', undefined, move)).toBeUndefined();
    expect(remapFileActionRelative('/repo', 'docs/a.md', move)).toBe('docs/a.md');
  });

  test('gives the new relative path, null for a path gone or moved out of the folder', () => {
    expect(remapFileActionRelative('/repo', 'src/a.ts', move)).toBe('lib/a.ts');
    expect(remapFileActionRelative('/repo', 'src/a.ts', change('/repo', 'src'))).toBeNull();
    expect(remapFileActionRelative('/repo', 'src/a.ts', change('/repo', 'src', 'lib', { newProjectPath: '/other' }))).toBeNull();
  });

  test('works on Windows paths', () => {
    api.platform = 'win32';
    expect(remapFileActionRelative('C:\\repo', 'src\\a.ts', change('C:\\repo', 'src', 'lib'))).toBe('lib\\a.ts');
    expect(remapFileActionRelative('C:\\repo', 'src\\a.ts', change('C:\\repo', 'src', 'lib', { newProjectPath: 'D:\\x' }))).toBeNull();
  });
});

describe('openUnsupportedFile', () => {
  test('does nothing for a file the preview can read', async () => {
    expect(await openUnsupportedFile(null, '/a.bin')).toBe(false);
    expect(await openUnsupportedFile({ code: 'OTHER' }, '/a.bin')).toBe(false);
    expect(api.openFileExternally).not.toHaveBeenCalled();
  });

  test('opens the file in its default application, and says why when it cannot', async () => {
    api.openFileExternally.mockResolvedValueOnce({ ok: true });
    expect(await openUnsupportedFile({ code: 'PREVIEW_UNAVAILABLE' }, '/a.bin', '/repo')).toBe(true);
    expect(api.openFileExternally).toHaveBeenCalledWith('/a.bin', '/repo');
    expect(ui.alerts).toEqual([]);
    api.openFileExternally.mockResolvedValueOnce({ ok: false, error: 'No app' });
    api.openFileExternally.mockResolvedValueOnce(null);
    api.openFileExternally.mockRejectedValueOnce(new Error('Blocked'));
    api.openFileExternally.mockRejectedValueOnce(new Error(''));
    for (let i = 0; i < 4; i++) expect(await openUnsupportedFile({ code: 'PREVIEW_UNAVAILABLE' }, '/a.bin')).toBe(true);
    expect(ui.alerts).toEqual(['No app', 'Could not open the file in its default application.', 'Blocked', 'Could not open the file in its default application.']);
  });
});

const entry = (extra: Partial<FileEntry> = {}): FileEntry => ({ name: 'a.ts', relativePath: 'src/a.ts', type: 'file', viewable: true, ...extra });
const item = (items: FileMenuItem[], label: string): FileMenuItem =>
  must(
    items.find((one) => one.label === label),
    label,
  );

describe('fileEntryMenuItems', () => {
  test('lists the actions of a file, named for the platform', () => {
    const open = vi.fn();
    const items = fileEntryMenuItems('/repo', entry(), open);
    expect(items.map((one) => one.head ?? one.label ?? '---')).toEqual(['a.ts', 'Open in editor / preview', 'Reveal in File Manager', 'Who changed it', '---', 'Copy path', 'Copy relative path', '---', 'Rename…', 'Move to Trash…']);
    expect(item(items, 'Open in editor / preview').onClick).toBe(open);
    expect(item(items, 'Open in editor / preview').disabled).toBe(false);
    api.platform = 'darwin';
    expect(fileEntryMenuItems('/repo', entry()).some((one) => one.label === 'Reveal in Finder')).toBe(true);
    api.platform = 'win32';
    const win = fileEntryMenuItems('C:\\repo', entry({ viewable: false, type: 'symlink' }));
    expect(win.map((one) => one.label).filter(Boolean)).toContain('Reveal in Explorer');
    expect(win.map((one) => one.label).filter(Boolean)).toContain('Move to Recycle Bin…');
    expect(item(win, 'Open in default application').disabled).toBe(true);
  });

  test('"Who changed it" asks about the whole path of a file, and is off for a folder', () => {
    item(fileEntryMenuItems('/repo/', entry()), 'Who changed it').onClick?.();
    expect(openWhoChanged).toHaveBeenCalledWith('/repo/src/a.ts');
    expect(item(fileEntryMenuItems('/repo', entry({ type: 'directory' })), 'Who changed it').disabled).toBe(true);
  });

  test('offers a folder to open, and copies its paths', () => {
    const items = fileEntryMenuItems('/repo', entry({ type: 'directory', name: 'src', relativePath: 'src' }));
    expect(nth(items, 1).label).toBe('Open folder');
    item(items, 'Copy path').onClick?.();
    item(items, 'Copy relative path').onClick?.();
    expect(callsOf(api.writeClipboard)).toEqual([['/repo/src'], ['src']]);
  });

  test('reveals and opens through the main process and says nothing when it works', async () => {
    api.manageProjectEntry.mockResolvedValue({ ok: true });
    const items = fileEntryMenuItems('/repo', entry({ type: 'directory' }));
    await nth(items, 1).onClick?.();
    await item(items, 'Reveal in File Manager').onClick?.();
    expect(callsOf(api.manageProjectEntry)).toEqual([
      ['/repo', 'src/a.ts', 'open-folder', undefined],
      ['/repo', 'src/a.ts', 'reveal', undefined],
    ]);
    expect(ui.alerts).toEqual([]);
  });

  test('says what went wrong, with the error or with the usual words', async () => {
    const items = fileEntryMenuItems('/repo', entry());
    api.manageProjectEntry.mockResolvedValueOnce({ ok: false, error: 'Denied' });
    api.manageProjectEntry.mockResolvedValueOnce(null);
    api.manageProjectEntry.mockRejectedValueOnce(new Error('Boom'));
    api.manageProjectEntry.mockRejectedValueOnce(new Error(''));
    for (let i = 0; i < 4; i++) await item(items, 'Reveal in File Manager').onClick?.();
    expect(ui.alerts).toEqual(['Denied', 'Could not complete the file action.', 'Boom', 'Could not complete the file action.']);
  });

  test('renames after asking, and stops on no answer or the same name', async () => {
    const items = fileEntryMenuItems('/repo', entry());
    const rename = item(items, 'Rename…');
    await rename.onClick?.();
    ui.prompt = 'a.ts';
    await rename.onClick?.();
    expect(api.manageProjectEntry).not.toHaveBeenCalled();
    ui.prompt = 'b.ts';
    api.manageProjectEntry.mockResolvedValueOnce({ ok: true, cancelled: false });
    await rename.onClick?.();
    expect(api.manageProjectEntry).toHaveBeenCalledWith('/repo', 'src/a.ts', 'rename', 'b.ts');
  });

  test('tells the explorers of a rename or a move to the Trash, unless it was cancelled', async () => {
    const applied: string[] = [];
    setViewerPageHooks({
      applyProjectFileAction: (result) => {
        applied.push(`project:${JSON.stringify(result)}`);
      },
      applyBrowserFileAction: (result) => {
        applied.push(`browser:${JSON.stringify(result)}`);
      },
    });
    const items = fileEntryMenuItems('/repo', entry());
    api.manageProjectEntry.mockResolvedValueOnce({ ok: true, cancelled: true });
    await item(items, 'Move to Trash…').onClick?.();
    expect(applied).toEqual([]);
    api.manageProjectEntry.mockResolvedValueOnce({ ok: true, trashed: 1 });
    await item(items, 'Move to Trash…').onClick?.();
    expect(applied).toEqual(['project:{"ok":true,"trashed":1}', 'browser:{"ok":true,"trashed":1}']);
  });

  test('works with only one explorer, and with none', async () => {
    const items = fileEntryMenuItems('/repo', entry());
    api.manageProjectEntry.mockResolvedValue({ ok: true });
    setViewerPageHooks({ applyBrowserFileAction: () => {} });
    await item(items, 'Move to Trash…').onClick?.();
    clearViewerHooks('applyBrowserFileAction');
    setViewerPageHooks({ applyProjectFileAction: () => {} });
    await item(items, 'Move to Trash…').onClick?.();
    expect(ui.alerts).toEqual([]);
  });

  test('refuses to rename or trash what the browser has a diff open for, and only asks where there is a browser', async () => {
    const items = fileEntryMenuItems('/repo', entry());
    const allowed = vi.fn((_root: string, path: string) => path !== 'src/a.ts');
    setViewerPageHooks({ canManageBrowserEntry: allowed });
    await item(items, 'Move to Trash…').onClick?.();
    await item(items, 'Rename…').onClick?.();
    expect(ui.alerts).toEqual(['Resolve or close the open diff for this item before changing it.', 'Resolve or close the open diff for this item before changing it.']);
    expect(allowed).toHaveBeenCalledWith('/repo', 'src/a.ts');
    expect(api.manageProjectEntry).not.toHaveBeenCalled();
    api.manageProjectEntry.mockResolvedValueOnce({ ok: true });
    await item(items, 'Reveal in File Manager').onClick?.();
    expect(allowed).toHaveBeenCalledTimes(2);
  });
});

describe('bindFileEntryMenu', () => {
  test('opens the menu at the pointer on a right click, and at the row on the menu key or Shift+F10', () => {
    const row = document.createElement('div');
    document.body.append(row);
    bindFileEntryMenu(row, '/repo', entry());
    const click = new MouseEvent('contextmenu', { clientX: 12, clientY: 34, bubbles: true, cancelable: true });
    row.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(ui.positions).toEqual([{ x: 12, y: 34 }]);
    for (const init of [{ key: 'ContextMenu' }, { key: 'F10', shiftKey: true }]) {
      const down = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
      row.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(true);
    }
    for (const init of [{ key: 'F10' }, { key: 'Enter' }]) {
      const down = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
      row.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(false);
    }
    expect(ui.positions).toEqual([{ x: 12, y: 34 }, { anchor: row }, { anchor: row }]);
    expect(unchecked<FileMenuItem[]>(ui.menus[0])[0]).toEqual({ head: 'a.ts' });
    row.remove();
  });
});
