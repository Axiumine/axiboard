// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, render } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { EditorView } from '@codemirror/view';
import { CodeEditor } from './CodeEditor';
import type { EditorHandle } from './CodeEditor';
import { MergeView } from './MergeView';
import { editor, editorAvailable } from './factories';

/** A stand-in for an editor the bundle makes: what the wrappers call on it. */
interface FakeView {
  parent: Element;
  options: Record<string, unknown>;
  text: string;
  destroyed: boolean;
  focused: number;
  dom: HTMLElement;
  destroy(): void;
  focus(): void;
}

const GLOBALS = ['createCodeEditor', 'createUnifiedMergeViewer', 'createMergeViewer', 'cmGetText', 'cmSetText'] as const;

/** Puts stand-ins for the editor bundle's globals on window; returns what they saw. */
function fakeBundle() {
  const made: FakeView[] = [];
  const make = (parent: Element, options: Record<string, unknown>, text: string): FakeView => {
    const dom = document.createElement('div');
    dom.className = 'cm-editor';
    parent.appendChild(dom);
    const view: FakeView = {
      parent, options, text, destroyed: false, focused: 0, dom,
      destroy() { this.destroyed = true; dom.remove(); },
      focus() { this.focused++; },
    };
    made.push(view);
    return view;
  };
  const setText = vi.fn((view: FakeView, text: string) => { const changed = view.text !== text; view.text = text; return changed; });
  const w = window as unknown as Record<string, unknown>;
  w.createCodeEditor = vi.fn((parent: Element, options: Record<string, unknown> = {}) => make(parent, options, String(options.doc ?? '')));
  w.createUnifiedMergeViewer = vi.fn((parent: Element, original: string, modified: string, filename: string, options: Record<string, unknown> = {}) => make(parent, { original, filename, ...options }, modified));
  w.createMergeViewer = vi.fn((parent: Element, original: string, modified: string, filename: string) => {
    const b = make(parent, { original, filename, layout: 'split' }, modified);
    return { a: null, b, destroy: () => b.destroy() };
  });
  w.cmGetText = vi.fn((view: FakeView | { b: FakeView }) => ('b' in view ? view.b.text : view.text));
  w.cmSetText = setText;
  return { made, setText, globals: w };
}

afterEach(() => {
  const w = window as unknown as Record<string, unknown>;
  for (const name of GLOBALS) delete w[name];
});

describe('the factories facade', () => {
  test('looks the bundle up when called, and says when the page has none', () => {
    expect(editorAvailable()).toBe(false);
    expect(() => editor.createCodeEditor(document.createElement('div'), {})).toThrow(/codemirror-bundle\.js.*createCodeEditor/);
    const bundle = fakeBundle();
    expect(editorAvailable()).toBe(true);
    const host = document.createElement('div');
    editor.createCodeEditor(host, { doc: 'x', filename: 'a.js' });
    expect(bundle.globals.createCodeEditor).toHaveBeenCalledWith(host, { doc: 'x', filename: 'a.js' });
  });
});

describe('<CodeEditor>', () => {
  test('makes one editor with its options, keeps it over renders, puts a new doc in, destroys it on unmount', () => {
    const bundle = fakeBundle();
    const onReady = vi.fn();
    const view = render(<CodeEditor className="files-editor" doc="one" filename="a.ts" readOnly onReady={onReady} />);
    expect(bundle.made).toHaveLength(1);
    const made = bundle.made[0];
    expect(made.parent).toBe(view.container.querySelector('.files-editor'));
    expect(made.options).toEqual({ doc: 'one', filename: 'a.ts', readOnly: true });
    expect(onReady).toHaveBeenCalledWith(made);
    view.rerender(<CodeEditor className="files-editor" doc="one" filename="b.ts" readOnly onReady={onReady} />);
    expect(bundle.made).toHaveLength(1);
    expect(bundle.setText).not.toHaveBeenCalled();
    view.rerender(<CodeEditor className="files-editor" doc="two" filename="b.ts" readOnly onReady={onReady} />);
    expect(bundle.made).toHaveLength(1);
    expect(bundle.setText).toHaveBeenCalledWith(made, 'two');
    expect(made.text).toBe('two');
    view.unmount();
    expect(made.destroyed).toBe(true);
  });

  test('onChange: the latest handler hears the edits; without one, the editor gets none', () => {
    const bundle = fakeBundle();
    const first = vi.fn();
    const second = vi.fn();
    const view = render(<CodeEditor doc="" onChange={first} />);
    const listener = bundle.made[0].options.onChange as (update: unknown) => void;
    listener('edit 1');
    view.rerender(<CodeEditor doc="" onChange={second} />);
    listener('edit 2');
    expect(first.mock.calls).toEqual([['edit 1']]);
    expect(second.mock.calls).toEqual([['edit 2']]);
    render(<CodeEditor doc="" />);
    expect(bundle.made[1].options).toEqual({ doc: '' });
  });

  test("onSave hears the editor's cm-save and stops it there", () => {
    const bundle = fakeBundle();
    const onSave = vi.fn();
    const outside = vi.fn();
    const view = render(<div onClick={() => {}}><CodeEditor doc="" onSave={onSave} /></div>);
    view.container.addEventListener('cm-save', outside);
    act(() => { bundle.made[0].dom.dispatchEvent(new CustomEvent('cm-save', { bubbles: true })); });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(outside).not.toHaveBeenCalled();
  });

  test('the ref gives the editor, its text, setText and focus', () => {
    const bundle = fakeBundle();
    const ref = createRef<EditorHandle>();
    render(<CodeEditor doc="abc" ref={ref} />);
    const made = bundle.made[0];
    expect(ref.current!.view).toBe(made as unknown as EditorView);
    expect(ref.current!.text()).toBe('abc');
    expect(ref.current!.setText('abd')).toBe(true);
    expect(made.text).toBe('abd');
    ref.current!.focus();
    expect(made.focused).toBe(1);
  });
});

describe('<MergeView>', () => {
  test('one column: createUnifiedMergeViewer with its options, once, destroyed on unmount', () => {
    const bundle = fakeBundle();
    const onDocChange = vi.fn();
    const view = render(<MergeView className="diff" original="a" modified="b" filename="f.js" readOnly collapse={false} onDocChange={onDocChange} />);
    expect(bundle.globals.createUnifiedMergeViewer).toHaveBeenCalledTimes(1);
    const [parent, original, modified, filename, options] = (bundle.globals.createUnifiedMergeViewer as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(parent).toBe(view.container.querySelector('.diff'));
    expect([original, modified, filename]).toEqual(['a', 'b', 'f.js']);
    expect(Object.keys(options).sort()).toEqual(['collapse', 'onDocChange', 'readOnly']);
    expect(options.readOnly).toBe(true);
    expect(options.collapse).toBe(false);
    options.onDocChange('edit');
    expect(onDocChange).toHaveBeenCalledWith('edit');
    view.rerender(<MergeView className="diff" original="x" modified="y" filename="f.js" readOnly collapse={false} />);
    expect(bundle.made).toHaveLength(1);
    view.unmount();
    expect(bundle.made[0].destroyed).toBe(true);
  });

  test("two columns: createMergeViewer, and the handle reads the edited side", () => {
    const bundle = fakeBundle();
    const ref = createRef<EditorHandle>();
    const view = render(<MergeView original="old" modified="new" filename="f.md" layout="split" ref={ref} />);
    expect(bundle.globals.createMergeViewer).toHaveBeenCalledWith(view.container.firstChild, 'old', 'new', 'f.md');
    expect(ref.current!.view).toBe(bundle.made[0] as unknown as EditorView);
    expect(ref.current!.text()).toBe('new');
    view.unmount();
    expect(bundle.made[0].destroyed).toBe(true);
  });
});
