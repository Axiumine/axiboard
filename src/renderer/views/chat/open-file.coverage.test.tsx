// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opening a file the conversation names (open-file.ts): the main process resolves it, one match opens in the file
// panel, several ask which one, none (or a failure) says so.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { showContextMenu, placeMenu, alertOnTarget, openFileInPanel } = vi.hoisted(() => ({
  showContextMenu: vi.fn<(items: MenuItem[], at: { x: number; y: number }) => unknown>(),
  placeMenu: vi.fn<(...args: unknown[]) => void>(),
  alertOnTarget: vi.fn<(...args: unknown[]) => void>(),
  openFileInPanel: vi.fn<(...args: unknown[]) => void>(),
}));
vi.mock('../../ui/context-menu', () => ({ showContextMenu, placeMenu }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget }));
vi.mock('../files/file-panel', () => ({ openFileInPanel }));
vi.mock('./session-source', () => ({ fileContextOf: (id: string) => ({ cwd: `/work/${id}`, projectRoot: null, folders: [] }) }));

import { openFileRef } from './open-file';
import { must } from '../../../../testing/must';

type MenuItem = { head?: string; label?: string; hint?: string; onClick?: () => void };
const resolveTerminalFiles = vi.fn();

beforeEach(() => {
  Object.assign(window, { api: { resolveTerminalFiles } });
});
afterEach(() => {
  Reflect.deleteProperty(window, 'api');
  for (const fn of [showContextMenu, placeMenu, alertOnTarget, openFileInPanel, resolveTerminalFiles]) fn.mockReset();
});

describe('openFileRef', () => {
  test('one match opens in the panel at its line and column; the main process gets the session folder', async () => {
    resolveTerminalFiles.mockResolvedValue([{ filePath: '/work/a.ts', line: 12, column: 3 }]);
    await openFileRef('s1', 'a.ts:12:3');
    expect(resolveTerminalFiles).toHaveBeenCalledWith(['a.ts:12:3'], { cwd: '/work/s1', projectRoot: null, folders: [] });
    expect(openFileInPanel).toHaveBeenCalledWith('s1', '/work/a.ts', { line: 12, column: 3 });
    expect(alertOnTarget).not.toHaveBeenCalled();
  });

  test('a target without a path opens nothing', async () => {
    resolveTerminalFiles.mockResolvedValue([{ line: 4 }]);
    await openFileRef('s1', 'x');
    expect(openFileInPanel).not.toHaveBeenCalled();
    expect(alertOnTarget).not.toHaveBeenCalled();
  });

  test('no match says which name could not be opened: the last part of the path, the whole ref when empty', async () => {
    resolveTerminalFiles.mockResolvedValue([null]);
    await openFileRef('s1', ' src/deep/gone.ts:9 ');
    expect(alertOnTarget).toHaveBeenLastCalledWith('Could not open gone.ts');
    resolveTerminalFiles.mockResolvedValue(null);
    await openFileRef('s1', 'folder/');
    expect(alertOnTarget).toHaveBeenLastCalledWith('Could not open folder/');
    expect(openFileInPanel).not.toHaveBeenCalled();
  });

  test('a failed lookup says the same', async () => {
    resolveTerminalFiles.mockRejectedValue(new Error('gone'));
    await openFileRef('s1', 'a.ts');
    expect(alertOnTarget).toHaveBeenCalledWith('Could not open a.ts');
  });

  test('several matches ask which one where the click was; each entry opens its own file', async () => {
    resolveTerminalFiles.mockResolvedValue([{ choices: [
      { filePath: '/work/a.ts', line: 3, column: 7, label: 'the first' },
      { filePath: '/work/b.ts', line: 5 },
      { filePath: '/work/c.ts' },
      { line: 8 },
    ] }]);
    const menu = { el: true };
    showContextMenu.mockReturnValue(menu);
    await openFileRef('s1', 'x.ts', { x: 40, y: 50 });
    const [items, at] = must(showContextMenu.mock.calls[0]);
    expect(at).toEqual({ x: 40, y: 50 });
    expect(placeMenu).toHaveBeenCalledWith(menu, { x: 40, y: 50 });
    expect(items.map((i) => [i.head, i.label, i.hint])).toEqual([
      ['Open which file?', undefined, undefined],
      [undefined, 'the first', '/work/a.ts:3:7'],
      [undefined, '/work/b.ts:5', '/work/b.ts:5'],
      [undefined, '/work/c.ts', '/work/c.ts'],
      [undefined, ':8', ':8'],
    ]);
    items[2]?.onClick?.();
    expect(openFileInPanel).toHaveBeenCalledWith('s1', '/work/b.ts', { line: 5, column: undefined });
    items[4]?.onClick?.();
    expect(openFileInPanel).toHaveBeenCalledTimes(1);
  });

  test('the menu defaults to the top left corner of the window', async () => {
    resolveTerminalFiles.mockResolvedValue([{ choices: [{ filePath: '/work/a.ts' }] }]);
    await openFileRef('s1', 'a.ts');
    expect(showContextMenu.mock.calls[0]?.[1]).toEqual({ x: 20, y: 20 });
  });

  test('an empty choices list opens the target itself', async () => {
    resolveTerminalFiles.mockResolvedValue([{ filePath: '/work/a.ts', choices: [] }]);
    await openFileRef('s1', 'a.ts');
    expect(showContextMenu).not.toHaveBeenCalled();
    expect(openFileInPanel).toHaveBeenCalledWith('s1', '/work/a.ts', { line: undefined, column: undefined });
  });
});
