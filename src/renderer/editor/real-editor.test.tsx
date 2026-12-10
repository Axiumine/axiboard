// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// <CodeEditor> and <MergeView> on the real editor (core.ts), installed on
// window as codemirror-setup.ts does for the pages. The test imports the
// editor's modules itself; island code never does (factories.ts).
import { act, render } from '@testing-library/react';
import { createRef, StrictMode } from 'react';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { EditorView } from '@codemirror/view';
import {
  createCodeEditor, createMergeViewer, createUnifiedMergeViewer, editorText, setEditorText,
} from './core';
import { CodeEditor } from './CodeEditor';
import type { EditorHandle } from './CodeEditor';
import { MergeView } from './MergeView';

const installed = {
  createCodeEditor, createMergeViewer, createUnifiedMergeViewer, cmGetText: editorText, cmSetText: setEditorText,
};

beforeAll(() => { Object.assign(window, installed); });
afterAll(() => { for (const name of Object.keys(installed)) delete (window as unknown as Record<string, unknown>)[name]; });

describe('the real editor in the wrappers', () => {
  test('<CodeEditor>: one CodeMirror in its element (StrictMode too), the file\'s line breaks kept, gone on unmount', () => {
    const ref = createRef<EditorHandle>();
    const view = render(<StrictMode><CodeEditor className="host" doc={'a\r\nb'} filename="x.js" ref={ref} /></StrictMode>);
    const host = view.container.querySelector('.host')!;
    expect(host.querySelectorAll('.cm-editor')).toHaveLength(1);
    expect(ref.current!.view).toBeInstanceOf(EditorView);
    expect(ref.current!.view!.state.doc.toString()).toBe('a\nb');
    expect(ref.current!.text()).toBe('a\r\nb');
    view.rerender(<StrictMode><CodeEditor className="host" doc={'a\r\nc'} filename="x.js" ref={ref} /></StrictMode>);
    expect(host.querySelectorAll('.cm-editor')).toHaveLength(1);
    expect(ref.current!.text()).toBe('a\r\nc');
    view.unmount();
    expect(host.querySelectorAll('.cm-editor')).toHaveLength(0);
  });

  test('<CodeEditor> onChange hears typing', () => {
    const ref = createRef<EditorHandle>();
    const changes: string[] = [];
    render(<CodeEditor doc="x" onChange={update => changes.push(update.state.doc.toString())} ref={ref} />);
    act(() => { ref.current!.view!.dispatch({ changes: { from: 1, insert: 'y' } }); });
    expect(changes).toEqual(['xy']);
  });

  test('<MergeView>: one column and two columns', () => {
    const one = createRef<EditorHandle>();
    const two = createRef<EditorHandle>();
    const view = render(<>
      <MergeView className="one" original={'a\nb\n'} modified={'a\nc\n'} filename="f.txt" ref={one} />
      <MergeView className="two" original={'a\nb\n'} modified={'a\nc\n'} filename="f.txt" layout="split" ref={two} />
    </>);
    expect(view.container.querySelectorAll('.one .cm-editor')).toHaveLength(1);
    expect(one.current!.text()).toBe('a\nc\n');
    expect(view.container.querySelectorAll('.two .cm-mergeView .cm-editor')).toHaveLength(2);
    expect(two.current!.text()).toBe('a\nc\n');
    view.unmount();
    expect(view.container.querySelectorAll('.cm-editor')).toHaveLength(0);
  });
});
