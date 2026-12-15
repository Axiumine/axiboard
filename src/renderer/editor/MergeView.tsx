// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// <MergeView>: the changes from one text to another in the app's one editor
// (createUnifiedMergeViewer in one column, createMergeViewer in two), in a
// React tree. Like <CodeEditor> it wraps the instance the editor bundle makes:
// made once when the component mounts, destroyed when it unmounts, never
// re-created by a render. Its props are read when it is made: to compare
// other texts, give the component another `key`.
import { useImperativeHandle, useLayoutEffect, useRef } from 'react';
import type { Ref } from 'react';
import type { EditorView, ViewUpdate } from '@codemirror/view';
import type { MergeView as CmMergeView } from '@codemirror/merge';
import { editor } from './factories';
import { defined, editorHandle, useSaveEvent } from './CodeEditor';
import type { EditorHandle } from './CodeEditor';

interface MergeViewProps {
  /** The text the changes are measured from. */
  original: string;
  /** The text shown (and edited, when not read-only). */
  modified: string;
  /** Picks the language. */
  filename?: string;
  /** 'unified' (one column, the default) or 'split' (two columns, the original read-only). */
  layout?: 'unified' | 'split';
  /** One column only: the text cannot be edited (default false, as createUnifiedMergeViewer). */
  readOnly?: boolean;
  /** One column only: accept and reject buttons on each change (default: when editable). */
  mergeControls?: boolean;
  /** One column only: false shows the unchanged lines too. */
  collapse?: boolean;
  /** One column only: every edit of the text. The latest handler is called. */
  onDocChange?: (update: ViewUpdate) => void;
  /** Cmd/Ctrl+S in the editor (its 'cm-save' event, which stops here). */
  onSave?: () => void;
  /** The editor once made: an EditorView in one column, a MergeView in two. */
  onReady?: (view: EditorView | CmMergeView) => void;
  className?: string;
  ref?: Ref<EditorHandle>;
}

function MergeView(props: MergeViewProps) {
  const { className, ref } = props;
  const host = useRef<HTMLDivElement>(null);
  const made = useRef<EditorView | CmMergeView | null>(null);
  const initial = useRef(props);
  const onDocChange = useRef(props.onDocChange);
  useLayoutEffect(() => { onDocChange.current = props.onDocChange; });

  useLayoutEffect(() => {
    const el = host.current;
    // The div this component renders holds the ref before its layout effect runs: the guard only narrows the type.
    /* v8 ignore if -- @preserve */
    if (!el) return undefined;
    const {
      original, modified, filename = '', layout = 'unified', readOnly, mergeControls, collapse, onReady,
    } = initial.current;
    let view: EditorView | CmMergeView;
    if (layout === 'split') {
      view = editor.createMergeViewer(el, original, modified, filename);
    } else {
      const options: Parameters<typeof editor.createUnifiedMergeViewer>[4] = defined({ readOnly, mergeControls, collapse });
      if (initial.current.onDocChange) options!.onDocChange = (update: ViewUpdate) => onDocChange.current?.(update);
      view = editor.createUnifiedMergeViewer(el, original, modified, filename, options);
    }
    made.current = view;
    if (onReady) onReady(view);
    return () => {
      made.current = null;
      view.destroy();
    };
  }, []);

  useSaveEvent(host, props.onSave);
  useImperativeHandle(ref, () => editorHandle(() => made.current), []);

  return <div className={className} ref={host} />;
}

export { MergeView };
export type { MergeViewProps };
