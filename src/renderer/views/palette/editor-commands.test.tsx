// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command palette's commands of the Files tab's editor and explorer (editor-commands.ts).
import { beforeEach, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  editors: new Map<string, unknown>(),
  made: [] as unknown[][],
  calls: [] as string[],
}));
vi.mock('../project-files/files-tab', () => ({
  projectEditors: h.editors,
  currentFilesRoot: () => '/work/shop',
  filesState: (_project: unknown, root: string) => ({ root }),
  selectedFolderOf: (state: { root: string }) => `${state.root}:src`,
  explorerNewEntry: (...args: unknown[]) => {
    h.made.push(args);
    return Promise.resolve();
  },
}));
vi.mock('../../editor/factories', () => ({
  editor: {
    formatDocument: () => {
      h.calls.push('format');
    },
    openGotoLine: () => {
      h.calls.push('line');
    },
    openSymbolPicker: () => {
      h.calls.push('symbol');
    },
    navigate: (_view: unknown, command: string) => {
      h.calls.push(command);
    },
  },
}));
vi.mock('../files-common/keys', () => ({ filesKeyHint: (mac: string) => mac }));

import { editorCommands } from './editor-commands';

const project = { id: 'p1', root: '/work/shop' };
const labels = () => editorCommands(project).map((command) => [command.label, command.keys].filter(Boolean).join(' '));
const run = (label: string) =>
  editorCommands(project)
    .find((command) => command.label === label)
    ?.run();
const panel = (over: Record<string, unknown> = {}) => ({
  isShown: () => true,
  editorView: {},
  toolbar: { previewBtn: { hidden: false } },
  _setPreview: (on: boolean) => {
    h.calls.push(`preview ${String(on)}`);
  },
  _togglePreview: () => {
    h.calls.push('toggle');
  },
  ...over,
});

beforeEach(() => {
  h.editors.clear();
  h.made = [];
  h.calls = [];
});

test('without a file on screen: a new file or folder, where the explorer would make it', async () => {
  expect(labels()).toEqual(['New file…', 'New folder…']);
  await run('New file…');
  await run('New folder…');
  expect(h.made).toEqual([
    [project, '/work/shop', '/work/shop:src', 'file'],
    [project, '/work/shop', '/work/shop:src', 'folder'],
  ]);
  h.editors.set('p1', { panel: panel({ isShown: () => false }) });
  expect(labels()).toHaveLength(2);
  h.editors.set('p1', { panel: panel({ editorView: null }) });
  expect(labels()).toHaveLength(2);
  h.editors.set('p1', { panel: null });
  expect(labels()).toHaveLength(2);
});

test('with a file on screen: Format, Go to line and Go to symbol out of the preview, and the preview where it has one', () => {
  h.editors.set('p1', { panel: panel() });
  expect(labels()).toEqual([
    'New file…',
    'New folder…',
    'Format document ⇧⌥F',
    'Go to line… ⌃G',
    'Go to symbol… ⇧⌘O',
    'Go to definition or usages F12',
    'Find usages ⇧F12',
    'Go to implementation ⌘F12',
    'Go to type declaration',
    'Go to what it implements',
    'Go to the last edit ⇧⌘⌫',
    'Next problem F8',
    'Previous problem ⇧F8',
    'Next method ⌘K ⌘↓',
    'Previous method ⌘K ⌘↑',
    'Show or hide the preview',
  ]);
  for (const label of ['Format document', 'Go to line…', 'Go to symbol…', 'Show or hide the preview']) run(label);
  expect(h.calls).toEqual(['format', 'preview false', 'line', 'preview false', 'symbol', 'toggle']);
  h.editors.set('p1', { panel: panel({ toolbar: { previewBtn: { hidden: true } } }) });
  expect(labels()).not.toContain('Show or hide the preview');
  h.editors.set('p1', { panel: panel({ toolbar: {} }) });
  expect(labels()).not.toContain('Show or hide the preview');
});

test('the places to go to from the cursor run in the editor, out of the preview', () => {
  h.editors.set('p1', { panel: panel() });
  run('Find usages');
  run('Next method');
  expect(h.calls).toEqual(['preview false', 'usages', 'preview false', 'nextMethod']);
});
