// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session file panel reaches outside itself (file-panel-page.ts): each member hands its call to the module
// that owns it, the diff views are the editor bundle's, and a session is looked up open, listed, then pending.
import { afterEach, describe, expect, test, vi } from 'vitest';

const calls = vi.hoisted(() => ({
  EditorTabs: { name: 'EditorTabs' },
  ViewerPanel: { name: 'ViewerPanel' },
  editorProjectName: vi.fn<(path: string) => string>(),
  editorProjectRoot: vi.fn<(path: string) => { root: string } | null>(),
  editorRelativePath: vi.fn<(root: string | null | undefined, path: string) => string | null>(),
  bindFileEntryMenu: vi.fn<(...args: unknown[]) => void>(),
  openUnsupportedFile: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  projectEntryPath: vi.fn<(root: string, relative?: string) => string>(),
  remapFileActionPath: vi.fn<(...args: unknown[]) => string | null | undefined>(),
  remapFileActionRelative: vi.fn<(...args: unknown[]) => string | null | undefined>(),
  flashButtonText: vi.fn<(...args: unknown[]) => void>(),
  flushViewerDrafts: vi.fn<() => boolean>(),
  applyProjectFileAction: vi.fn(),
  projectTreeReveal: vi.fn<(tab: unknown) => unknown>(),
  gitChangesConfirm: vi.fn(),
  createMergeViewer: vi.fn<(...args: unknown[]) => unknown>(),
  createUnifiedMergeViewer: vi.fn<(...args: unknown[]) => unknown>(),
  editorGlobal: vi.fn<(name: string) => unknown>(),
}));
vi.mock('../viewer/editor-tabs', () => ({
  EditorTabs: calls.EditorTabs,
  editorProjectName: calls.editorProjectName,
  editorProjectRoot: calls.editorProjectRoot,
  editorRelativePath: calls.editorRelativePath,
}));
vi.mock('../viewer/file-actions', () => ({
  bindFileEntryMenu: calls.bindFileEntryMenu,
  openUnsupportedFile: calls.openUnsupportedFile,
  projectEntryPath: calls.projectEntryPath,
  remapFileActionPath: calls.remapFileActionPath,
  remapFileActionRelative: calls.remapFileActionRelative,
}));
vi.mock('../viewer/viewer-panel', () => ({ ViewerPanel: calls.ViewerPanel, flushViewerDrafts: calls.flushViewerDrafts }));
vi.mock('../viewer/viewer-toolbar', () => ({ flashButtonText: calls.flashButtonText }));
vi.mock('../project-files/files-tab', () => ({ applyProjectFileAction: calls.applyProjectFileAction, projectTreeReveal: calls.projectTreeReveal }));
vi.mock('../git-workspace/workspace', () => ({ gitChangesConfirm: calls.gitChangesConfirm }));
vi.mock('../../editor/factories', () => ({
  editor: { createMergeViewer: calls.createMergeViewer, createUnifiedMergeViewer: calls.createUnifiedMergeViewer },
  editorGlobal: calls.editorGlobal,
}));

import { openSessions, pendingSessions, sessionMap } from '../../app/shell/state';
import { page } from './file-panel-page';
import { unchecked } from '../../../../testing/stand-in';

afterEach(() => {
  openSessions.clear();
  pendingSessions.clear();
  sessionMap().clear();
  for (const fn of Object.values(calls)) if (typeof fn === 'function' && 'mockReset' in fn) (fn as { mockReset(): void }).mockReset();
});

describe('page: the calls that go out', () => {
  test('the hooks index.html has, and the viewers the panel opens files in', () => {
    expect(page.indexHooks()).toEqual({
      applyProjectFileAction: calls.applyProjectFileAction,
      projectTreeReveal: calls.projectTreeReveal,
      gitChangesConfirm: calls.gitChangesConfirm,
    });
    expect(page.editorTabs()).toBe(calls.EditorTabs);
    expect(page.viewerPanel()).toBe(calls.ViewerPanel);
  });

  test('the file entry helpers get their arguments and give back what they answered', async () => {
    calls.projectEntryPath.mockReturnValue('/root/a.ts');
    expect(page.projectEntryPath('/root', 'a.ts')).toBe('/root/a.ts');
    expect(calls.projectEntryPath).toHaveBeenCalledWith('/root', 'a.ts');
    const change = unchecked<never>({ type: 'rename', from: 'a', to: 'b' });
    calls.remapFileActionPath.mockReturnValue('/new');
    calls.remapFileActionRelative.mockReturnValue('new');
    expect(page.remapFileActionPath('/old', change)).toBe('/new');
    expect(page.remapFileActionRelative('/root', 'old', change)).toBe('new');
    expect(calls.remapFileActionPath).toHaveBeenCalledWith('/old', change);
    expect(calls.remapFileActionRelative).toHaveBeenCalledWith('/root', 'old', change);
    calls.openUnsupportedFile.mockResolvedValue(true);
    await expect(page.openUnsupportedFile({ code: 'binary' }, '/root/a.bin', '/root')).resolves.toBe(true);
    expect(calls.openUnsupportedFile).toHaveBeenCalledWith({ code: 'binary' }, '/root/a.bin', '/root');
    const row = document.createElement('div');
    const open = vi.fn();
    page.bindFileEntryMenu(row, '/root', unchecked({ name: 'a.ts' }), open);
    expect(calls.bindFileEntryMenu).toHaveBeenCalledWith(row, '/root', { name: 'a.ts' }, open);
  });

  test('the names a file has in the editor, the button that flashes, the reveal in the Files tab', () => {
    calls.editorProjectName.mockReturnValue('demo');
    calls.editorProjectRoot.mockReturnValue({ root: '/root' });
    calls.editorRelativePath.mockReturnValue('src/a.ts');
    expect(page.editorProjectName('/root/src/a.ts')).toBe('demo');
    expect(page.editorProjectRoot('/root/src/a.ts')).toEqual({ root: '/root' });
    expect(page.editorRelativePath('/root', '/root/src/a.ts')).toBe('src/a.ts');
    const button = document.createElement('button');
    page.flashButtonText(button, 'Copied');
    expect(calls.flashButtonText).toHaveBeenCalledWith(button, 'Copied');
    calls.flushViewerDrafts.mockReturnValueOnce(false);
    expect(page.flushViewerDrafts()).toBe(false);
    const reveal = vi.fn();
    calls.projectTreeReveal.mockReturnValue(reveal);
    expect(page.projectTreeReveal({ path: '/root/a.ts' })).toBe(reveal);
    calls.projectTreeReveal.mockReturnValue(null);
    expect(page.projectTreeReveal({ path: '/x', data: { root: '/x' } })).toBeNull();
  });

  test("the diff views are the editor bundle's", () => {
    const parent = document.createElement('div');
    const merge = { dom: parent };
    const unified = { dom: parent };
    calls.createMergeViewer.mockReturnValue(merge);
    calls.createUnifiedMergeViewer.mockReturnValue(unified);
    expect(page.createMergeViewer(parent, 'old', 'new', 'a.ts')).toBe(merge);
    expect(page.createUnifiedMergeViewer(parent, 'old', 'new', 'a.ts')).toBe(unified);
    expect(calls.createMergeViewer).toHaveBeenCalledWith(parent, 'old', 'new', 'a.ts');
    expect(calls.createUnifiedMergeViewer).toHaveBeenCalledWith(parent, 'old', 'new', { filename: 'a.ts' });
  });

  test("the text of a diff editor keeps its file's line breaks when the bundle can say them, else the document's", () => {
    const view = { dom: document.createElement('div'), destroy: vi.fn(), state: { doc: { toString: () => 'a\nb' } } };
    calls.editorGlobal.mockReturnValue((v: unknown) => (v === view ? 'a\r\nb' : ''));
    expect(page.diffEditorText(view)).toBe('a\r\nb');
    expect(calls.editorGlobal).toHaveBeenCalledWith('cmGetText');
    calls.editorGlobal.mockReturnValue(undefined);
    expect(page.diffEditorText(view)).toBe('a\nb');
  });
});

describe('page: the sessions', () => {
  test('a session is the open one, else the listed one, else the pending one; none when unknown', () => {
    expect(page.session('s1')).toBeNull();
    pendingSessions.set('s1', unchecked({ session: { projectPath: '/pending' } }));
    expect(page.session('s1')).toEqual({ projectPath: '/pending' });
    sessionMap().set('s1', unchecked({ projectPath: '/listed' }));
    expect(page.session('s1')).toEqual({ projectPath: '/listed' });
    openSessions.set('s1', unchecked({ session: { projectPath: '/open' } }));
    expect(page.session('s1')).toEqual({ projectPath: '/open' });
    pendingSessions.set('s2', unchecked({}));
    expect(page.session('s2')).toBeNull();
  });

  test('the terminal of an open session is its fit add-on, none for one that is not open', () => {
    const fitAddon = { fit: vi.fn() };
    openSessions.set('s1', unchecked({ session: {}, fitAddon }));
    openSessions.set('s2', unchecked({ session: {} }));
    expect(page.terminalOf('s1')).toBe(fitAddon);
    expect(page.terminalOf('s2')).toBeNull();
    expect(page.terminalOf('gone')).toBeNull();
  });
});
