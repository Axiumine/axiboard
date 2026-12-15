// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The wrappers' edges: a handle without an editor, the save event with and without a listener, onReady of the merge view,
// and the editor's preferences. The editor behind them is the real one (core.ts), installed on window as the pages do.
import { act, render, renderHook } from '@testing-library/react';
import { createRef } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import type { EditorView } from '@codemirror/view';
import {
  createCodeEditor, createMergeViewer, createUnifiedMergeViewer, editorText, setEditorText,
} from './core';
import { CodeEditor, editorHandle, useSaveEvent } from './CodeEditor';
import type { EditorHandle } from './CodeEditor';
import { MergeView } from './MergeView';
import { editor, requireEditorGlobal } from './factories';

const installed = {
  createCodeEditor, createMergeViewer, createUnifiedMergeViewer, cmGetText: editorText, cmSetText: setEditorText,
};

beforeAll(() => { Object.assign(window, installed); });
afterAll(() => { for (const name of Object.keys(installed)) Reflect.deleteProperty(window, name); });
afterEach(() => { Reflect.deleteProperty(window, 'cmEditorPrefs'); });

describe('editorHandle', () => {
  test('has no view, no text to set and nothing to focus while no editor is made', () => {
    const text = vi.fn(() => '');
    (window as unknown as Record<string, unknown>).cmGetText = text;
    const handle = editorHandle(() => null);
    expect(handle.view).toBeNull();
    expect(handle.setText('x')).toBe(false);
    expect(handle.text()).toBe('');
    expect(text).toHaveBeenCalledWith(null);
    handle.focus();
    (window as unknown as Record<string, unknown>).cmGetText = editorText;
  });

  test('gives the edited side of a two-column merge view', () => {
    const side = { id: 'b' } as unknown as EditorView;
    const handle = editorHandle(() => ({ a: {}, b: side }) as never);
    expect(handle.view).toBe(side);
  });
});

describe('the save event', () => {
  test('is left alone while no onSave listens', () => {
    const ref = createRef<EditorHandle>();
    const view = render(<CodeEditor doc="x" ref={ref} />);
    const outside = vi.fn();
    view.container.addEventListener('cm-save', outside);
    act(() => { ref.current?.view?.dom.dispatchEvent(new CustomEvent('cm-save', { bubbles: true })); });
    expect(outside).toHaveBeenCalledTimes(1);
  });

  test('has nothing to listen on before the editor\'s element is there', () => {
    const onSave = vi.fn();
    const { unmount } = renderHook(() => useSaveEvent({ current: null }, onSave));
    expect(onSave).not.toHaveBeenCalled();
    unmount();
  });

  test('reaches the latest onSave of a merge view', () => {
    const first = vi.fn();
    const second = vi.fn();
    const ref = createRef<EditorHandle>();
    const view = render(<MergeView original="a" modified="b" onSave={first} ref={ref} />);
    view.rerender(<MergeView original="a" modified="b" onSave={second} ref={ref} />);
    act(() => { ref.current?.view?.dom.dispatchEvent(new CustomEvent('cm-save', { bubbles: true })); });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('<MergeView> onReady', () => {
  test('is given the view of one column and the merge view of two', () => {
    const one = vi.fn();
    const two = vi.fn();
    render(<MergeView original="a" modified="b" onReady={one} />);
    render(<MergeView original="a" modified="b" layout="split" onReady={two} />);
    expect(one).toHaveBeenCalledTimes(1);
    expect((one.mock.calls[0]?.[0] as EditorView).state.doc.toString()).toBe('b');
    expect(two).toHaveBeenCalledTimes(1);
    expect(two.mock.calls[0]?.[0]).toHaveProperty('b');
  });

  test('hears the edits of one column through the latest onDocChange', () => {
    const changed = vi.fn();
    const ref = createRef<EditorHandle>();
    render(<MergeView original="a" modified="b" onDocChange={changed} ref={ref} />);
    act(() => { ref.current?.view?.dispatch({ changes: { from: 1, insert: 'c' } }); });
    expect(changed).toHaveBeenCalledTimes(1);
  });
});

describe('the editor\'s preferences', () => {
  test('are the page\'s cmEditorPrefs, and the factory says so when the page has none', () => {
    expect(() => editor.prefs()).toThrow(/no cmEditorPrefs/);
    const prefs = { names: ['wrap'] };
    (window as unknown as Record<string, unknown>).cmEditorPrefs = prefs;
    expect(editor.prefs()).toBe(prefs);
    expect(requireEditorGlobal('cmEditorPrefs')).toBe(prefs);
  });
});
