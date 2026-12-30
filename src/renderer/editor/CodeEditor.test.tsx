// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, render } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../testing/must';
import { nth } from '../../../testing/nth';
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

/** Calls the function the code gave the editor as option `name`; a missing one fails the test. */
function callOption(options: Record<string, unknown>, name: string, ...args: unknown[]): void {
  const fn = options[name];
  if (typeof fn !== 'function') throw new Error(`no ${name} option`);
  Reflect.apply(fn, undefined, args);
}

/** Puts stand-ins for the editor bundle's globals on window; returns what they saw. */
function fakeBundle() {
  const made: FakeView[] = [];
  const make = (parent: Element, options: Record<string, unknown>, text: string): FakeView => {
    const dom = document.createElement('div');
    dom.className = 'cm-editor';
    parent.appendChild(dom);
    const view: FakeView = {
      parent,
      options,
      text,
      destroyed: false,
      focused: 0,
      dom,
      destroy() {
        this.destroyed = true;
        dom.remove();
      },
      focus() {
        this.focused++;
      },
    };
    made.push(view);
    return view;
  };
  const setText = vi.fn((view: FakeView, text: string) => {
    const changed = view.text !== text;
    view.text = text;
    return changed;
  });
  const createCodeEditor = vi.fn((parent: Element, options: Record<string, unknown> = {}) => make(parent, options, typeof options.doc === 'string' ? options.doc : ''));
  const createUnifiedMergeViewer = vi.fn((parent: Element, original: string, modified: string, options: Record<string, unknown> = {}) => make(parent, { original, ...options }, modified));
  const createMergeViewer = vi.fn((parent: Element, original: string, modified: string, filename: string) => {
    const b = make(parent, { original, filename, layout: 'split' }, modified);
    return { a: null, b, destroy: () => b.destroy() };
  });
  Reflect.set(window, 'createCodeEditor', createCodeEditor);
  Reflect.set(window, 'createUnifiedMergeViewer', createUnifiedMergeViewer);
  Reflect.set(window, 'createMergeViewer', createMergeViewer);
  Reflect.set(
    window,
    'cmGetText',
    vi.fn((view: FakeView | { b: FakeView }) => ('b' in view ? view.b.text : view.text)),
  );
  Reflect.set(window, 'cmSetText', setText);
  return { made, setText, createCodeEditor, createUnifiedMergeViewer, createMergeViewer };
}

afterEach(() => {
  for (const name of GLOBALS) Reflect.deleteProperty(window, name);
});

describe('the factories facade', () => {
  test('looks the bundle up when called, and says when the page has none', () => {
    expect(editorAvailable()).toBe(false);
    expect(() => editor.createCodeEditor(document.createElement('div'), {})).toThrow(/codemirror-bundle\.js.*createCodeEditor/);
    const bundle = fakeBundle();
    expect(editorAvailable()).toBe(true);
    const host = document.createElement('div');
    editor.createCodeEditor(host, { doc: 'x', filename: 'a.js' });
    expect(bundle.createCodeEditor).toHaveBeenCalledWith(host, { doc: 'x', filename: 'a.js' });
  });
});

describe('<CodeEditor>', () => {
  test('makes one editor with its options, keeps it over renders, puts a new doc in, destroys it on unmount', () => {
    const bundle = fakeBundle();
    const onReady = vi.fn();
    const view = render(<CodeEditor className="files-editor" doc="one" filename="a.ts" readOnly onReady={onReady} />);
    expect(bundle.made).toHaveLength(1);
    const made = nth(bundle.made, 0);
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
    const first = vi.fn<(update: unknown) => void>();
    const second = vi.fn<(update: unknown) => void>();
    const view = render(<CodeEditor doc="" onChange={first} />);
    const { options } = nth(bundle.made, 0);
    callOption(options, 'onChange', 'edit 1');
    view.rerender(<CodeEditor doc="" onChange={second} />);
    callOption(options, 'onChange', 'edit 2');
    expect(first.mock.calls).toEqual([['edit 1']]);
    expect(second.mock.calls).toEqual([['edit 2']]);
    render(<CodeEditor doc="" />);
    expect(nth(bundle.made, 1).options).toEqual({ doc: '' });
  });

  test("onSave hears the editor's cm-save and stops it there", () => {
    const bundle = fakeBundle();
    const onSave = vi.fn();
    const outside = vi.fn();
    const view = render(
      <div onClick={() => {}}>
        <CodeEditor doc="" onSave={onSave} />
      </div>,
    );
    view.container.addEventListener('cm-save', outside);
    act(() => {
      nth(bundle.made, 0).dom.dispatchEvent(new CustomEvent('cm-save', { bubbles: true }));
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(outside).not.toHaveBeenCalled();
  });

  test('the ref gives the editor, its text, setText and focus', () => {
    const bundle = fakeBundle();
    const ref = createRef<EditorHandle>();
    render(<CodeEditor doc="abc" ref={ref} />);
    const made = nth(bundle.made, 0);
    const handle = must(ref.current);
    expect(handle.view).toBe(made);
    expect(handle.text()).toBe('abc');
    expect(handle.setText('abd')).toBe(true);
    expect(made.text).toBe('abd');
    handle.focus();
    expect(made.focused).toBe(1);
  });
});

describe('<MergeView>', () => {
  test('one column: createUnifiedMergeViewer with its options, once, destroyed on unmount', () => {
    const bundle = fakeBundle();
    const onDocChange = vi.fn();
    const view = render(<MergeView className="diff" original="a" modified="b" filename="f.js" readOnly collapse={false} onDocChange={onDocChange} />);
    expect(bundle.createUnifiedMergeViewer).toHaveBeenCalledTimes(1);
    const [parent, original, modified, options] = nth(bundle.createUnifiedMergeViewer.mock.calls, 0);
    expect(parent).toBe(view.container.querySelector('.diff'));
    const given = must(options);
    expect([original, modified, given.filename]).toEqual(['a', 'b', 'f.js']);
    expect(Object.keys(given).sort((a, b) => a.localeCompare(b))).toEqual(['collapse', 'filename', 'onDocChange', 'readOnly']);
    expect(given.readOnly).toBe(true);
    expect(given.collapse).toBe(false);
    callOption(given, 'onDocChange', 'edit');
    expect(onDocChange).toHaveBeenCalledWith('edit');
    view.rerender(<MergeView className="diff" original="x" modified="y" filename="f.js" readOnly collapse={false} />);
    expect(bundle.made).toHaveLength(1);
    view.unmount();
    expect(nth(bundle.made, 0).destroyed).toBe(true);
  });

  test('two columns: createMergeViewer, and the handle reads the edited side', () => {
    const bundle = fakeBundle();
    const ref = createRef<EditorHandle>();
    const view = render(<MergeView original="old" modified="new" filename="f.md" layout="split" ref={ref} />);
    expect(bundle.createMergeViewer).toHaveBeenCalledWith(view.container.firstChild, 'old', 'new', 'f.md');
    const handle = must(ref.current);
    expect(handle.view).toBe(nth(bundle.made, 0));
    expect(handle.text()).toBe('new');
    view.unmount();
    expect(nth(bundle.made, 0).destroyed).toBe(true);
  });
});
