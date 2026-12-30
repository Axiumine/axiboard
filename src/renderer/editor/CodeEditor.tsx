// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// <CodeEditor>: the app's one editor (editor/core.ts createCodeEditor) in a
// React tree. It wraps the instance the editor bundle makes (factories.ts):
// made once when the component mounts, destroyed when it unmounts, never
// re-created by a render. The options are the editor's own and are read when
// it is made; to show another file, give the component another `key`. A later
// `doc` is put in the editor as a file read again (cmSetText: only what
// differs changes, the cursor, the scroll and undo stay).
import { useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import type { Ref, RefObject } from 'react';
import type { EditorView, ViewUpdate } from '@codemirror/view';
import type { MergeView } from '@codemirror/merge';
import type { CodeEditorOptions, EditorHooks } from './core';
import { editor } from './factories';
import { present } from '../../common/present';

/** What <CodeEditor> and <MergeView> give through their `ref`. */
interface EditorHandle {
  /** The editor (the edited side's EditorView for a two-column diff), or null before it is made. */
  readonly view: EditorView | null;
  /** The text with its file's line breaks (cmGetText). */
  text(): string;
  /** Put `text` in as a file read again (cmSetText); whether anything changed. */
  setText(text: string): boolean;
  focus(): void;
}

/** The options of createCodeEditor that <CodeEditor> passes on, read when the editor is made. */
interface CodeEditorProps {
  /** The text it opens with; a later, different value is put in with cmSetText. */
  doc?: string;
  /** Picks the language (and the indentation and line breaks found in `doc`). */
  filename?: string;
  /** 'markdown' forces Markdown (the Plans and Notes editors). */
  language?: 'auto' | 'markdown';
  readOnly?: boolean;
  wrap?: boolean;
  /** false leaves out the status bar. */
  statusBar?: boolean;
  /** Leaves out the minimap and sticky scroll (by default, when there is no status bar). */
  compact?: boolean;
  /** The gutter's change marks (editable editors). */
  changeMarks?: boolean;
  /** The absolute path of the file on disk: its language server and Go to Definition. */
  file?: string | null;
  /** Where Go to Definition opens another file (openLocation, back, forward, remember). */
  hooks?: EditorHooks | null;
  /** Every edit of the text (typing, undo, a reload), not cursor moves. The latest handler is called. */
  onChange?: (update: ViewUpdate) => void;
  /** Cmd/Ctrl+S in the editor (its 'cm-save' event, which stops here). */
  onSave?: () => void;
  /** The editor, once made. */
  onReady?: (view: EditorView) => void;
  /** The class of the element the editor is made in. */
  className?: string;
  ref?: Ref<EditorHandle>;
}

/** The handle of an editor made by the bundle (an EditorView, or a MergeView for a two-column diff). */
/** The options `defined` keeps: one that may be undefined may be left out, and is never there as undefined. */
type Defined<T> = { [K in keyof T as undefined extends T[K] ? never : K]: T[K] } & { [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined> };

/** `options` without the ones left undefined, so the factory sees what a legacy caller would pass. */
function defined<T extends object>(options: T): Defined<T>;
function defined(options: object): object {
  return Object.fromEntries(Object.entries(options).filter(([, value]: [string, unknown]) => value !== undefined));
}

function editorHandle(current: () => EditorView | MergeView | null): EditorHandle {
  const view = (): EditorView | null => {
    const made = current();
    if (!made) return null;
    return 'b' in made ? made.b : made;
  };
  return {
    get view() {
      return view();
    },
    text: () => {
      const made = current();
      return editor.getText(made);
    },
    setText: (text: string) => {
      const target = view();
      return target ? editor.setText(target, text) : false;
    },
    focus: () => {
      view()?.focus();
    },
  };
}

/** Calls the latest `onSave` on the editor's 'cm-save' event in `host`. */
function useSaveEvent(host: RefObject<HTMLDivElement | null>, onSave: (() => void) | undefined): void {
  const latest = useRef(onSave);
  useLayoutEffect(() => {
    latest.current = onSave;
  });
  useEffect(() => {
    const el = host.current;
    if (!el) return undefined;
    const listener = (event: Event) => {
      if (!latest.current) return;
      event.stopPropagation();
      latest.current();
    };
    el.addEventListener('cm-save', listener);
    return () => el.removeEventListener('cm-save', listener);
  }, [host]);
}

function CodeEditor(props: Readonly<CodeEditorProps>) {
  const { doc, className, ref } = props;
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const initial = useRef(props);
  const onChange = useRef(props.onChange);
  useLayoutEffect(() => {
    onChange.current = props.onChange;
  });
  const madeWith = useRef<string | undefined>(undefined);

  useLayoutEffect(() => {
    // The div this component renders holds the ref before its layout effect runs.
    const el = present(host.current, 'editor host');
    const { doc: text = '', filename, language, readOnly, wrap, statusBar, compact, changeMarks, file, hooks, onReady } = initial.current;
    const options: Omit<CodeEditorOptions, 'merge'> = {
      doc: text,
      ...defined({ filename, language, readOnly, wrap, statusBar, compact, changeMarks, file, hooks }),
    };
    if (initial.current.onChange) options.onChange = (update: ViewUpdate) => onChange.current?.(update);
    const view = editor.createCodeEditor(el, options);
    viewRef.current = view;
    madeWith.current = text;
    if (onReady) onReady(view);
    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || doc === undefined || doc === madeWith.current) return;
    madeWith.current = doc;
    editor.setText(view, doc);
  }, [doc]);

  useSaveEvent(host, props.onSave);
  useImperativeHandle(ref, () => editorHandle(() => viewRef.current), []);

  return <div className={className} ref={host} />;
}

export { CodeEditor, defined, editorHandle, useSaveEvent };
export type { CodeEditorProps, EditorHandle };
