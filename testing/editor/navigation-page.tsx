// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor the tests of navigation.ts open, what they read of it and the server's and graph's answers they make.
import { vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { history } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { nth } from '../nth';
import type { WindowApi } from '../../src/common/ipc/types';
import { prefExtensions } from '../../src/renderer/editor/prefs';
import type { EditorContext, EditorHooks } from '../../src/renderer/editor/prefs';
import { navigationSupport } from '../../src/renderer/editor/navigation';

export const FILE = '/proj/src/a.ts';
export const DOC = 'function alpha() {}\nfunction beta() { alpha(); }\nclass Gamma {\n  delta() {}\n}\n';
export type Places = NonNullable<Awaited<ReturnType<WindowApi['editorFindUsages']>>>;

export const views: EditorView[] = [];
export const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
export const makeHooks = () => ({ remember: vi.fn(), openLocation: vi.fn(() => Promise.resolve(null)), edits: [] as NonNullable<EditorHooks['edits']> });

export function open(context: EditorContext = { file: FILE }, doc = DOC): EditorView {
  const host = document.body.appendChild(document.createElement('div'));
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: [prefExtensions(context), history(), javascript({ typescript: true }), navigationSupport()] }),
    parent: host,
  });
  views.push(view);
  return view;
}
export const caret = (view: EditorView, text: string): void => {
  view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf(text) } });
};
export const headLine = (view: EditorView): number => view.state.doc.lineAt(view.state.selection.main.head).number;
export const flashed = (view: EditorView): string => view.dom.querySelector('.cm-ax-flash')?.textContent ?? '';
export const press = (view: EditorView, key: string, over: KeyboardEventInit = {}): boolean => runScopeHandlers(view, new KeyboardEvent('keydown', { key, ...over }), 'editor');
export const rows = (): string[] => [...document.querySelectorAll('.cm-place-list .cm-symbol-row')].map((row) => row.textContent);
export const field = (): HTMLInputElement => nth(document.querySelectorAll<HTMLInputElement>('.cm-place-list input'), 0);
export const type = (key: string): void => {
  field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
};
export const place = (file: string, line: number, over: object = {}) => ({ file, line, column: 1, name: 'run', label: 'Function', text: 'alpha();', ...over });
export const answering = (answer: Places | null) => vi.fn(() => Promise.resolve(answer));
export const server = (places: unknown) => ({ placesAt: vi.fn(() => Promise.resolve(places)), setOpener: vi.fn<(opener: (file: string) => unknown) => void>(), definitionAt: vi.fn(() => Promise.resolve(places)) });
