// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command palette's @: the symbols of the file open in the Files tab (symbol-commands.ts).
import { expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({ editors: new Map<string, unknown>(), picked: [] as unknown[][] }));
vi.mock('../project-files/files-tab', () => ({ projectEditors: h.editors }));
vi.mock('../../editor/factories', () => ({
  editor: {
    documentSymbols: () => [
      { name: 'start', kind: 'function', from: 14, container: '' },
      { name: 'stop', kind: 'method', from: 30, container: 'Engine' },
    ],
  },
}));

import { symbolCommands } from './symbol-commands';

const project = { id: 'p1', root: '/work/shop' };
const lines = [
  { number: 1, from: 0 },
  { number: 2, from: 10 },
  { number: 3, from: 25 },
];
const view = { state: { doc: { lineAt: (at: number) => [...lines].reverse().find((line) => line.from <= at) } } };

test('the symbols of the file on screen, each going to its line and column; none without a file on screen', () => {
  expect(symbolCommands(project)).toEqual([]);
  h.editors.set('p1', { panel: { isShown: () => false, editorView: view } });
  expect(symbolCommands(project)).toEqual([]);
  h.editors.set('p1', { panel: { isShown: () => true, editorView: null } });
  expect(symbolCommands(project)).toEqual([]);
  h.editors.set('p1', {
    panel: {
      isShown: () => true,
      editorView: view,
      selectRange: (...args: unknown[]) => {
        h.picked.push(args);
      },
    },
  });
  const symbols = symbolCommands(project);
  expect(symbols.map((symbol) => [symbol.label, symbol.group, symbol.transient])).toEqual([
    ['start', 'function', true],
    ['stop', 'method · Engine', true],
  ]);
  for (const symbol of symbols) symbol.run();
  expect(h.picked).toEqual([
    [2, 4, 0],
    [3, 5, 0],
  ]);
});
